import { Injectable, inject } from '@angular/core';
import { BehaviorSubject, Subject } from 'rxjs';
import * as signalR from '@microsoft/signalr';
import { NotificationService } from './notification.service';
import { TokenService } from './token.service';

export interface Notification {
  id: string;
  userId?: string;
  message: string;
  isRead: boolean;
  sentDate: Date;
  type?: string;
  createdAt?: Date;
  updatedAt?: Date;
  isDeleted?: boolean;
}

export interface EntityChangedEvent {
  entityType: string;
  action: 'created' | 'updated' | 'deleted' | string;
  entityId: string;
  timestamp: string;
}

@Injectable({ providedIn: 'root' })
export class SignalRService {
  private readonly notificationService = inject(NotificationService);
  private readonly tokenService = inject(TokenService);

  private hubConnection: signalR.HubConnection | null = null;
  private connecting = false;

  private notificationsSubject = new BehaviorSubject<Notification[]>([]);
  public notifications$ = this.notificationsSubject.asObservable();

  private entityChangedSubject = new Subject<EntityChangedEvent>();
  public entityChanged$ = this.entityChangedSubject.asObservable();

  constructor() {
    if (this.tokenService.getToken()) {
      this.startConnection();
    }
  }

  startConnection(): void {
    if (this.hubConnection || this.connecting) {
      return;
    }

    const token = this.tokenService.getToken();
    if (!token) {
      return;
    }

    this.connecting = true;
    const connection = new signalR.HubConnectionBuilder()
      .withUrl('/hubs/notifications', {
        accessTokenFactory: () => this.tokenService.getToken() || '',
      })
      .withAutomaticReconnect()
      .configureLogging(signalR.LogLevel.Warning)
      .build();

    connection.on('ReceiveNotification', (payload: any) => {
      const notif: Notification = {
        id: String(payload?.id || payload?.Id || crypto.randomUUID()),
        message: String(payload?.message || payload?.Message || ''),
        isRead: false,
        sentDate: new Date(payload?.sentDate || payload?.SentDate || Date.now()),
        type: String(payload?.type || payload?.Type || 'info'),
      };
      if (notif.message) {
        this.pushNotification(notif);
      }
    });

    connection.on('EntityChanged', (payload: any) => {
      const evt: EntityChangedEvent = {
        entityType: String(payload?.entityType || payload?.EntityType || ''),
        action: String(payload?.action || payload?.Action || ''),
        entityId: String(payload?.entityId || payload?.EntityId || ''),
        timestamp: String(payload?.timestamp || payload?.Timestamp || new Date().toISOString()),
      };
      if (evt.entityType) {
        this.entityChangedSubject.next(evt);
      }
    });

    connection
      .start()
      .then(() => {
        this.hubConnection = connection;
        this.connecting = false;
      })
      .catch(() => {
        this.connecting = false;
      });
  }

  /**
   * Emits a local entity-change signal immediately after an API mutation succeeds
   * so in-app views refresh even if WebSocket delivery lags or is offline.
   */
  notifyLocalChange(entityType: string, action: 'created' | 'updated' | 'deleted', entityId = ''): void {
    this.entityChangedSubject.next({
      entityType,
      action,
      entityId,
      timestamp: new Date().toISOString(),
    });
  }

  pushNotification(notification: Notification): void {
    const current = this.notificationsSubject.value;
    this.notificationsSubject.next([notification, ...current]);
    this.notificationService.info(notification.message, 'System Update');
  }

  markNotificationAsRead(id: string): void {
    if (!id) return;
    this.notificationsSubject.next(
      this.notificationsSubject.value.map((n) => (n.id === id ? { ...n, isRead: true } : n)),
    );
  }

  markAllNotificationsAsRead(): void {
    this.notificationsSubject.next(this.notificationsSubject.value.map((n) => ({ ...n, isRead: true })));
  }

  dismissNotification(id: string): void {
    if (!id) return;
    this.notificationsSubject.next(this.notificationsSubject.value.filter((n) => n.id !== id));
  }

  stopConnection(): void {
    if (this.hubConnection) {
      void this.hubConnection.stop();
      this.hubConnection = null;
    }
    this.connecting = false;
  }
}
