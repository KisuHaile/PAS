import { Component, signal, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { ReturnMaterialRequestsService, ReturnListDto } from '../../../../core/services/return-material-requests.service';
import { TokenService } from '../../../../core/services/token.service';

@Component({
  selector: 'app-my-returns',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './my-returns.component.html',
  styleUrls: ['./my-returns.component.scss']
})
export class MyReturnsComponent implements OnInit {
  private readonly returnService = inject(ReturnMaterialRequestsService);
  private readonly tokenService = inject(TokenService);
  private readonly router = inject(Router);

  protected readonly returns = signal<ReturnListDto[]>([]);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);

  ngOnInit(): void {
    this.loadReturns();
  }

  private loadReturns(): void {
    // Check authentication
    if (!this.tokenService.getToken() || this.tokenService.isTokenExpired()) {
      this.error.set('Please login to view your return requests.');
      return;
    }

    this.loading.set(true);
    this.error.set(null);

    this.returnService.getAll({ pageSize: 50 }).subscribe({
      next: (response) => {
        if (response.success && response.data) {
          this.returns.set(response.data.items);
          console.log('✅ Loaded return requests:', response.data.items.length);
        } else {
          this.returns.set([]);
        }
        this.loading.set(false);
      },
      error: (error) => {
        console.error('❌ Failed to load return requests:', error);
        this.error.set('Failed to load return requests from the server.');
        this.returns.set([]);
        this.loading.set(false);
      }
    });
  }

  protected refresh(): void {
    this.loadReturns();
  }

  protected createNewReturn(): void {
    this.router.navigate(['/employee/returns/create']);
  }

  protected viewDetails(returnId: string): void {
    // Navigate to return details (if implemented)
    console.log('View return details:', returnId);
    alert(`Return details for ${returnId} - Feature coming soon!`);
  }

  protected getStatusClass(status: string): string {
    switch (status.toLowerCase()) {
      case 'pending':
        return 'status-pending';
      case 'approved':
        return 'status-approved';
      case 'rejected':
        return 'status-rejected';
      case 'processed':
        return 'status-processed';
      default:
        return 'status-unknown';
    }
  }

  protected formatDate(dateString: string): string {
    try {
      return new Date(dateString).toLocaleDateString();
    } catch {
      return dateString;
    }
  }
}
