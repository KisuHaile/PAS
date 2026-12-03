using System;
using Domain.Common;

namespace Domain.Compliance
{
    public class ComplianceAudit : BaseEntity
    {
        public const string StatusPlanned = "Planned";
        public const string StatusInProgress = "In Progress";
        public const string StatusCompleted = "Completed";

        public string Reference { get; private set; } = string.Empty;

        public string Title { get; private set; } = string.Empty;

        public string Scope { get; private set; } = string.Empty;

        public string Status { get; private set; } = StatusPlanned;

        public string LeadAuditorName { get; private set; } = string.Empty;

        public DateTime PlannedStartDate { get; private set; }

        public DateTime DueDate { get; private set; }

        public DateTime? CompletedDate { get; private set; }

        public string? Findings { get; private set; }

        public Guid CreatedById { get; private set; }

        private ComplianceAudit()
        {
        }

        public ComplianceAudit(
            string reference,
            string title,
            string scope,
            string leadAuditorName,
            DateTime plannedStartDate,
            DateTime dueDate,
            Guid createdById,
            string? findings = null)
        {
            Reference = reference.Trim();
            Title = title.Trim();
            Scope = scope.Trim();
            Status = StatusPlanned;
            LeadAuditorName = leadAuditorName.Trim();
            PlannedStartDate = plannedStartDate;
            DueDate = dueDate;
            Findings = string.IsNullOrWhiteSpace(findings) ? null : findings.Trim();
            CreatedById = createdById;
        }

        public void UpdateReference(string reference)
        {
            Reference = reference.Trim();
        }

        public void UpdateDetails(
            string title,
            string scope,
            string leadAuditorName,
            DateTime plannedStartDate,
            DateTime dueDate,
            string? findings)
        {
            if (string.Equals(Status, StatusCompleted, StringComparison.OrdinalIgnoreCase))
            {
                throw new InvalidOperationException("Completed audits cannot be edited.");
            }

            Title = title.Trim();
            Scope = scope.Trim();
            LeadAuditorName = leadAuditorName.Trim();
            PlannedStartDate = plannedStartDate;
            DueDate = dueDate;
            Findings = string.IsNullOrWhiteSpace(findings) ? null : findings.Trim();
            MarkUpdated();
        }

        public void Start()
        {
            if (!string.Equals(Status, StatusPlanned, StringComparison.OrdinalIgnoreCase))
            {
                throw new InvalidOperationException("Only Planned audits can be started.");
            }

            Status = StatusInProgress;
            MarkUpdated();
        }

        public void Complete(string findings)
        {
            if (!string.Equals(Status, StatusInProgress, StringComparison.OrdinalIgnoreCase))
            {
                throw new InvalidOperationException("Only In Progress audits can be completed.");
            }

            if (string.IsNullOrWhiteSpace(findings))
            {
                throw new InvalidOperationException("Findings are required to complete an audit.");
            }

            Status = StatusCompleted;
            Findings = findings.Trim();
            CompletedDate = DateTime.UtcNow;
            MarkUpdated();
        }
    }
}
