import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';

export interface ApprovalLevel {
  level: number;
  role: string;
  approvalLimit: string;
  escalationTo: string;
  sla: string;
}

export interface SubstituteApprover {
  role: string;
  primaryApprover: string;
  substituteApprover: string;
  status: string;
}

export interface ApprovalLimit {
  role: string;
  perRequest: string;
  monthlyLimit: string;
  annualLimit: string;
  requiresJustification: string;
}

@Component({
  selector: 'app-approver-matrix-page',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './approver-matrix-page.component.html',
  styleUrl: './approver-matrix-page.component.scss',
})
export class ApproverMatrixPageComponent {
  approvalLevels: ApprovalLevel[] = [];

  substituteApprovers: SubstituteApprover[] = [];

  approvalLimits: ApprovalLimit[] = [];

  addSubstitute(): void {
    console.log('Adding substitute approver');
    alert('Opening substitute approver dialog');
  }

  editWorkflowRules(): void {
    console.log('Editing workflow rules');
    alert('Opening workflow rules editor');
  }

  editLevel(level: number): void {
    console.log('Editing level:', level);
    alert(`Editing approval level ${level}`);
  }

  viewLevel(level: number): void {
    console.log('Viewing level:', level);
    alert(`Viewing approval level ${level}`);
  }

  viewSubstitute(role: string): void {
    console.log('Viewing substitute for role:', role);
    alert(`Viewing substitute for ${role}`);
  }

  editSubstitute(role: string): void {
    console.log('Editing substitute for role:', role);
    alert(`Editing substitute for ${role}`);
  }
}
