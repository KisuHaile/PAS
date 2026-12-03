import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { SharedModule } from '../../shared/shared.module';

// Notifications (standalone; imported for legacy child route)
import { NotificationListComponent } from './notifications/pages/notification-list/notification-list.component';

// Audit Trail
import { AuditTrailComponent } from './audit-trail/pages/audit-trail/audit-trail.component';
import { AuditTrailService } from './audit-trail/services/audit-trail.service';

const routes: Routes = [
  { path: '', component: AuditTrailComponent },
  { path: 'notifications', component: NotificationListComponent },
];

@NgModule({
  declarations: [AuditTrailComponent],
  imports: [SharedModule, RouterModule.forChild(routes), NotificationListComponent],
  providers: [AuditTrailService],
})
export class CommonModule {}
