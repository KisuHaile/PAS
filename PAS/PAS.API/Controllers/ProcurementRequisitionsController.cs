using Application.Common.Interfaces;
using Domain.Common;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.SignalR;
using Persistence.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using PAS.API.Configurations;
using PAS.API.Hubs;
using PAS.API.Models.Responses;
using PAS.API.Services;
using Swashbuckle.AspNetCore.Annotations;
using System.Net;
using System.Text;
using System.Text.Json;

namespace PAS.API.Controllers;

[Authorize]
[Route("api/[controller]")]
[ApiController]
public class ProcurementRequisitionsController : BaseApiController
{
    private static readonly SemaphoreSlim FileLock = new(1, 1);
    private static readonly JsonSerializerOptions JsonOpts = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        WriteIndented = true
    };

    private readonly ILogger<ProcurementRequisitionsController> _logger;
    private readonly IEmailService _emailService;
    private readonly IApplicationDbContext _context;
    private readonly ICurrentUserService _currentUser;
    private readonly IHubContext<NotificationHub> _hubContext;
    private readonly FileStorageSettings _fileStorage;

    public ProcurementRequisitionsController(
        ILogger<ProcurementRequisitionsController> logger,
        IEmailService emailService,
        IApplicationDbContext context,
        ICurrentUserService currentUser,
        IHubContext<NotificationHub> hubContext,
        IOptions<FileStorageSettings> fileStorageOptions)
    {
        _logger = logger;
        _emailService = emailService;
        _context = context;
        _currentUser = currentUser;
        _hubContext = hubContext;
        _fileStorage = fileStorageOptions.Value;
    }

    public record ProcurementRequisitionItemDto(
        Guid ItemId,
        string ItemName,
        string SKU,
        string UnitOfMeasure,
        int CurrentStock,
        int MinStock,
        int RequestedQty);

    public class ProcurementRequisitionRecord
    {
        public Guid Id { get; set; }
        public string RequisitionNumber { get; set; } = string.Empty;
        public string CompanyName { get; set; } = string.Empty;
        public string CompanyEmail { get; set; } = string.Empty;
        public string ContactPerson { get; set; } = string.Empty;
        public string Urgency { get; set; } = "normal";
        public string Notes { get; set; } = string.Empty;
        public string EmailSubject { get; set; } = string.Empty;
        public string EmailBody { get; set; } = string.Empty;
        public string Status { get; set; } = "Submitted";
        public bool EmailSent { get; set; }
        public DateTime? EmailSentAt { get; set; }
        public string? EmailError { get; set; }
        public string? AiReplyStatus { get; set; }
        public double? AiReplyConfidence { get; set; }
        public string? AiReplySummary { get; set; }
        public string? AiEngine { get; set; }
        public string? SupplierReplyFrom { get; set; }
        public string? SupplierReplySubject { get; set; }
        public string? SupplierReplySnippet { get; set; }
        public DateTime? SupplierReplyAt { get; set; }
        public DateTime? LastCheckedAt { get; set; }
        public DateTime? CompletedAt { get; set; }
        public string? CompletedBy { get; set; }
        public string CreatedBy { get; set; } = string.Empty;
        public DateTime CreatedAt { get; set; }
        public List<ProcurementRequisitionItemDto> Items { get; set; } = new();
    }

    public record CreateProcurementRequisitionRequest(
        string CompanyName,
        string? CompanyEmail,
        string? ContactPerson,
        string? Urgency,
        string? Notes,
        string? EmailSubject,
        string? EmailBody,
        List<ProcurementRequisitionItemDto> Items);

    public record SendProcurementEmailRequest(
        string? CompanyEmail,
        string? Subject,
        string? Body);

    public record CheckReplyRequest(
        string? ReplyFrom,
        string? ReplySubject,
        string? ReplyBody);

    private static string ResolveStoreFilePath(FileStorageSettings fileStorage)
    {
        var baseDir = !string.IsNullOrWhiteSpace(fileStorage.LocalPath)
            ? Path.GetFullPath(fileStorage.LocalPath)
            : Path.Combine(AppContext.BaseDirectory, "App_Data");
        Directory.CreateDirectory(baseDir);
        return Path.Combine(baseDir, "procurement-requisitions.json");
    }

    private string GetStoreFilePath() => ResolveStoreFilePath(_fileStorage);

    private static async Task<List<ProcurementRequisitionRecord>> ReadAllStaticAsync(string path, CancellationToken ct)
    {
        if (!System.IO.File.Exists(path))
            return new List<ProcurementRequisitionRecord>();

        var json = await System.IO.File.ReadAllTextAsync(path, ct);
        if (string.IsNullOrWhiteSpace(json))
            return new List<ProcurementRequisitionRecord>();

        var list = JsonSerializer.Deserialize<List<ProcurementRequisitionRecord>>(json, JsonOpts)
                   ?? new List<ProcurementRequisitionRecord>();

        foreach (var rec in list)
        {
            if (rec.EmailSent && string.Equals(rec.Status, "EmailSent", StringComparison.OrdinalIgnoreCase))
            {
                rec.Status = "Pending";
                rec.AiReplyStatus ??= "Pending";
                rec.AiReplySummary ??= "Email sent to supplier; awaiting reply.";
            }
        }
        return list;
    }

    private static async Task WriteAllStaticAsync(string path, List<ProcurementRequisitionRecord> records, CancellationToken ct)
    {
        var json = JsonSerializer.Serialize(records, JsonOpts);
        await System.IO.File.WriteAllTextAsync(path, json, ct);
    }

    private async Task<List<ProcurementRequisitionRecord>> ReadAllAsync(CancellationToken ct) =>
        await ReadAllStaticAsync(GetStoreFilePath(), ct);

    private async Task WriteAllAsync(List<ProcurementRequisitionRecord> records, CancellationToken ct) =>
        await WriteAllStaticAsync(GetStoreFilePath(), records, ct);

    [HttpGet]
    [SwaggerOperation(Summary = "Get procurement requisitions, optionally filtered by company name, sent status, or status")]
    public async Task<ActionResult<ApiResponse<List<ProcurementRequisitionRecord>>>> GetAll(
        [FromQuery] string? companyName = null,
        [FromQuery] bool? sentOnly = null,
        [FromQuery] string? status = null,
        CancellationToken ct = default)
    {
        await FileLock.WaitAsync(ct);
        try
        {
            var records = await ReadAllAsync(ct);
            if (sentOnly == true)
            {
                records = records.Where(r => r.EmailSent).ToList();
            }
            if (!string.IsNullOrWhiteSpace(status))
            {
                var st = status.Trim();
                records = records.Where(r => string.Equals(r.Status, st, StringComparison.OrdinalIgnoreCase)).ToList();
            }
            if (!string.IsNullOrWhiteSpace(companyName))
            {
                var q = companyName.Trim();
                records = records
                    .Where(r => r.CompanyName.Contains(q, StringComparison.OrdinalIgnoreCase))
                    .ToList();
            }

            var ordered = records.OrderByDescending(r => r.CreatedAt).ToList();
            return Ok(ApiResponse<List<ProcurementRequisitionRecord>>.SuccessResponse(ordered));
        }
        finally
        {
            FileLock.Release();
        }
    }

    [HttpGet("{id:guid}")]
    [SwaggerOperation(Summary = "Get a procurement requisition by ID")]
    public async Task<ActionResult<ApiResponse<ProcurementRequisitionRecord>>> GetById(
        Guid id,
        CancellationToken ct = default)
    {
        await FileLock.WaitAsync(ct);
        try
        {
            var records = await ReadAllAsync(ct);
            var match = records.FirstOrDefault(r => r.Id == id);
            if (match == null)
                return NotFound(ApiResponse<object>.ErrorResponse("Procurement requisition not found.", 404));

            return Ok(ApiResponse<ProcurementRequisitionRecord>.SuccessResponse(match));
        }
        finally
        {
            FileLock.Release();
        }
    }

    [HttpPost]
    [Authorize(Roles = "Admin,Manager")]
    [SwaggerOperation(Summary = "Create a new company procurement requisition")]
    public async Task<ActionResult<ApiResponse<ProcurementRequisitionRecord>>> Create(
        [FromBody] CreateProcurementRequisitionRequest request,
        CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(request.CompanyName))
            return BadRequest(ApiResponse<object>.ErrorResponse("Company name is required.", 400));

        if (request.Items == null || request.Items.Count == 0 || request.Items.Any(i => i.RequestedQty <= 0))
            return BadRequest(ApiResponse<object>.ErrorResponse("At least one item with quantity greater than 0 is required.", 400));

        ProcurementRequisitionRecord created;
        await FileLock.WaitAsync(ct);
        try
        {
            var records = await ReadAllAsync(ct);
            var reqNumber = $"PR-{DateTime.UtcNow:yyyyMMdd}-{(records.Count + 1):D4}";
            var id = Guid.NewGuid();
            var createdBy = _currentUser.EmployeeName ?? _currentUser.Username ?? "System Administrator";

            var defaultSubject = $"Purchase Requisition Request ({reqNumber}) - {request.CompanyName.Trim()}";
            var defaultBody = BuildDefaultLetterText(
                reqNumber,
                request.CompanyName.Trim(),
                request.ContactPerson?.Trim() ?? string.Empty,
                request.Items,
                request.Notes?.Trim() ?? string.Empty,
                createdBy);

            created = new ProcurementRequisitionRecord
            {
                Id = id,
                RequisitionNumber = reqNumber,
                CompanyName = request.CompanyName.Trim(),
                CompanyEmail = request.CompanyEmail?.Trim() ?? string.Empty,
                ContactPerson = request.ContactPerson?.Trim() ?? string.Empty,
                Urgency = string.IsNullOrWhiteSpace(request.Urgency) ? "normal" : request.Urgency.Trim(),
                Notes = request.Notes?.Trim() ?? string.Empty,
                EmailSubject = string.IsNullOrWhiteSpace(request.EmailSubject) ? defaultSubject : request.EmailSubject.Trim(),
                EmailBody = string.IsNullOrWhiteSpace(request.EmailBody) ? defaultBody : request.EmailBody.Trim(),
                Status = "Submitted",
                EmailSent = false,
                CreatedBy = createdBy,
                CreatedAt = DateTime.UtcNow,
                Items = request.Items
            };

            records.Add(created);
            await WriteAllAsync(records, ct);
        }
        finally
        {
            FileLock.Release();
        }

        if (_currentUser.UserGuid.HasValue)
        {
            _context.AuditTrails.Add(new AuditTrail(
                _currentUser.UserGuid.Value,
                "CREATE",
                "ProcurementRequisition",
                created.Id));
            await _context.SaveChangesAsync(ct);
        }

        await _hubContext.Clients.All.SendAsync("EntityChanged", new
        {
            EntityType = "ProcurementRequisition",
            Action = "created",
            EntityId = created.Id,
            Timestamp = DateTime.UtcNow
        }, ct);

        return Ok(ApiResponse<ProcurementRequisitionRecord>.SuccessResponse(created, "Procurement requisition created successfully."));
    }

    [HttpPost("{id:guid}/send-email")]
    [Authorize(Roles = "Admin,Manager")]
    [SwaggerOperation(Summary = "Send formal procurement letter email to company")]
    public async Task<ActionResult<ApiResponse<object>>> SendFormalEmail(
        Guid id,
        [FromBody] SendProcurementEmailRequest request,
        CancellationToken ct = default)
    {
        ProcurementRequisitionRecord? record;
        string recipientEmail;
        string subject;
        string bodyText;

        await FileLock.WaitAsync(ct);
        try
        {
            var records = await ReadAllAsync(ct);
            record = records.FirstOrDefault(r => r.Id == id);
            if (record == null)
                return NotFound(ApiResponse<object>.ErrorResponse("Procurement requisition not found.", 404));

            recipientEmail = !string.IsNullOrWhiteSpace(request?.CompanyEmail)
                ? request.CompanyEmail.Trim()
                : record.CompanyEmail;

            subject = !string.IsNullOrWhiteSpace(request?.Subject)
                ? request.Subject.Trim()
                : record.EmailSubject;

            bodyText = !string.IsNullOrWhiteSpace(request?.Body)
                ? request.Body.Trim()
                : record.EmailBody;

            record.CompanyEmail = recipientEmail;
            record.EmailSubject = subject;
            record.EmailBody = bodyText;
            await WriteAllAsync(records, ct);
        }
        finally
        {
            FileLock.Release();
        }

        if (string.IsNullOrWhiteSpace(recipientEmail))
            return BadRequest(ApiResponse<object>.ErrorResponse("Recipient company email address is required.", 400));

        var htmlBody = BuildHtmlEmail(record, bodyText);
        var mailtoUrl = $"mailto:{Uri.EscapeDataString(recipientEmail)}?subject={Uri.EscapeDataString(subject)}&body={Uri.EscapeDataString(bodyText)}";

        var sent = false;
        string? errorMsg = null;

        try
        {
            await _emailService.SendEmailAsync(recipientEmail, subject, htmlBody);
            sent = true;
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "SMTP delivery failed for procurement requisition {Id}", id);
            errorMsg = ex.Message;
        }

        await FileLock.WaitAsync(ct);
        try
        {
            var records = await ReadAllAsync(ct);
            var target = records.FirstOrDefault(r => r.Id == id);
            if (target != null)
            {
                target.EmailSent = sent;
                target.EmailSentAt = sent ? DateTime.UtcNow : target.EmailSentAt;
                target.EmailError = errorMsg;
                if (sent)
                {
                    target.Status = "Pending";
                    target.AiReplyStatus = "Pending";
                    target.AiReplySummary = $"Email sent to {recipientEmail}; AI is monitoring inbox for supplier reply.";
                    target.LastCheckedAt = DateTime.UtcNow;
                }
                await WriteAllAsync(records, ct);
                record = target;
            }
        }
        finally
        {
            FileLock.Release();
        }

        await _hubContext.Clients.All.SendAsync("EntityChanged", new
        {
            EntityType = "ProcurementRequisition",
            Action = "updated",
            EntityId = id,
            Timestamp = DateTime.UtcNow
        }, ct);

        return Ok(ApiResponse<object>.SuccessResponse(new
        {
            sent,
            error = errorMsg,
            mailtoUrl,
            record
        }, sent
            ? $"Formal requisition email sent to {recipientEmail}."
            : $"Formal letter saved, but SMTP delivery failed ({errorMsg}). You can still download the PDF or use your mail client."));
    }

    [HttpPost("check-replies")]
    [Authorize(Roles = "Admin,Manager")]
    [SwaggerOperation(Summary = "Scan supplier inbox replies and classify status (Pending, Approved, Rejected) with AI")]
    public async Task<ActionResult<ApiResponse<object>>> CheckAllReplies(CancellationToken ct = default)
    {
        var summary = await CheckPendingRepliesCoreAsync(HttpContext.RequestServices, null, ct);
        return Ok(ApiResponse<object>.SuccessResponse(summary, summary.Message));
    }

    [HttpPost("{id:guid}/check-reply")]
    [Authorize(Roles = "Admin,Manager")]
    [SwaggerOperation(Summary = "Check or analyze supplier email reply for a specific requisition with AI")]
    public async Task<ActionResult<ApiResponse<object>>> CheckSingleReply(
        Guid id,
        [FromBody] CheckReplyRequest? request = null,
        CancellationToken ct = default)
    {
        if (request != null && (!string.IsNullOrWhiteSpace(request.ReplyBody) || !string.IsNullOrWhiteSpace(request.ReplySubject)))
        {
            var ai = HttpContext.RequestServices.GetRequiredService<ProcurementReplyAiService>();
            ProcurementRequisitionRecord? updated = null;
            string previousStatus = string.Empty;

            await FileLock.WaitAsync(ct);
            try
            {
                var path = GetStoreFilePath();
                var records = await ReadAllStaticAsync(path, ct);
                var target = records.FirstOrDefault(r => r.Id == id);
                if (target == null)
                    return NotFound(ApiResponse<object>.ErrorResponse("Procurement requisition not found.", 404));

                if (!target.EmailSent)
                    return BadRequest(ApiResponse<object>.ErrorResponse("Requisition email has not been sent to the supplier yet.", 400));

                previousStatus = target.Status;
                var subject = request.ReplySubject?.Trim() ?? target.EmailSubject;
                var body = request.ReplyBody?.Trim() ?? string.Empty;
                var classification = await ai.ClassifyReplyAsync(subject, body, target.CompanyName, target.RequisitionNumber, ct);

                target.AiReplyStatus = classification.Decision;
                target.AiReplyConfidence = classification.Confidence;
                target.AiReplySummary = classification.Summary;
                target.AiEngine = classification.Engine;
                target.SupplierReplyFrom = string.IsNullOrWhiteSpace(request.ReplyFrom) ? target.CompanyEmail : request.ReplyFrom.Trim();
                target.SupplierReplySubject = subject;
                target.SupplierReplySnippet = body.Length > 280 ? body[..280] + "..." : body;
                target.SupplierReplyAt = DateTime.UtcNow;
                target.LastCheckedAt = DateTime.UtcNow;
                if (!string.Equals(target.Status, "Completed", StringComparison.OrdinalIgnoreCase))
                {
                    target.Status = classification.Decision;
                }

                await WriteAllStaticAsync(path, records, ct);
                updated = target;
            }
            finally
            {
                FileLock.Release();
            }

            if (updated != null && !string.Equals(previousStatus, updated.Status, StringComparison.OrdinalIgnoreCase))
            {
                await NotifyDecisionChangeAsync(HttpContext.RequestServices, updated, ct);
            }

            return Ok(ApiResponse<object>.SuccessResponse(new
            {
                checkedCount = 1,
                updatedCount = updated != null ? 1 : 0,
                record = updated
            }, $"AI classified supplier reply as {updated?.Status}."));
        }

        var summary = await CheckPendingRepliesCoreAsync(HttpContext.RequestServices, id, ct);
        return Ok(ApiResponse<object>.SuccessResponse(summary, summary.Message));
    }

    [HttpPost("{id:guid}/complete")]
    [Authorize(Roles = "Admin,Manager")]
    [SwaggerOperation(Summary = "Mark an Approved supplier requisition as Completed")]
    public async Task<ActionResult<ApiResponse<ProcurementRequisitionRecord>>> CompleteRequisition(
        Guid id,
        CancellationToken ct = default)
    {
        ProcurementRequisitionRecord? updated = null;
        await FileLock.WaitAsync(ct);
        try
        {
            var records = await ReadAllAsync(ct);
            var target = records.FirstOrDefault(r => r.Id == id);
            if (target == null)
                return NotFound(ApiResponse<object>.ErrorResponse("Procurement requisition not found.", 404));

            if (!target.EmailSent)
                return BadRequest(ApiResponse<object>.ErrorResponse("Only requisitions sent to a supplier can be completed.", 400));

            if (!string.Equals(target.Status, "Approved", StringComparison.OrdinalIgnoreCase))
                return BadRequest(ApiResponse<object>.ErrorResponse($"Requisition must be Approved before marking Completed (current status: {target.Status}).", 400));

            target.Status = "Completed";
            target.CompletedAt = DateTime.UtcNow;
            target.CompletedBy = _currentUser.EmployeeName ?? _currentUser.Username ?? "System Administrator";

            await WriteAllAsync(records, ct);
            updated = target;
        }
        finally
        {
            FileLock.Release();
        }

        if (_currentUser.UserGuid.HasValue)
        {
            _context.AuditTrails.Add(new AuditTrail(
                _currentUser.UserGuid.Value,
                "COMPLETE",
                "ProcurementRequisition",
                id));
            await _context.SaveChangesAsync(ct);
        }

        await _hubContext.Clients.All.SendAsync("EntityChanged", new
        {
            EntityType = "ProcurementRequisition",
            Action = "updated",
            EntityId = id,
            Timestamp = DateTime.UtcNow
        }, ct);

        return Ok(ApiResponse<ProcurementRequisitionRecord>.SuccessResponse(
            updated!,
            $"Requisition {updated!.RequisitionNumber} marked as Completed."));
    }

    public record ReplyCheckSummary(int CheckedCount, int UpdatedCount, List<ProcurementRequisitionRecord> Records, string Message);

    public static async Task<ReplyCheckSummary> CheckPendingRepliesCoreAsync(
        IServiceProvider sp,
        Guid? specificId,
        CancellationToken ct)
    {
        var fileStorage = sp.GetRequiredService<IOptions<FileStorageSettings>>().Value;
        var ai = sp.GetRequiredService<ProcurementReplyAiService>();
        var logger = sp.GetRequiredService<ILogger<ProcurementRequisitionsController>>();
        var path = ResolveStoreFilePath(fileStorage);

        List<ProcurementRequisitionRecord> candidates;
        DateTime earliestSent;

        await FileLock.WaitAsync(ct);
        try
        {
            var records = await ReadAllStaticAsync(path, ct);
            candidates = records
                .Where(r => r.EmailSent &&
                            (specificId == null || r.Id == specificId.Value) &&
                            !string.Equals(r.Status, "Completed", StringComparison.OrdinalIgnoreCase))
                .ToList();

            if (specificId == null)
            {
                candidates = candidates
                    .Where(r => string.Equals(r.Status, "Pending", StringComparison.OrdinalIgnoreCase) ||
                                string.Equals(r.Status, "EmailSent", StringComparison.OrdinalIgnoreCase))
                    .ToList();
            }

            if (candidates.Count == 0)
            {
                return new ReplyCheckSummary(0, 0, records.Where(r => r.EmailSent).OrderByDescending(r => r.CreatedAt).ToList(),
                    "No sent pending requisitions to check.");
            }

            earliestSent = candidates.Min(c => c.EmailSentAt ?? c.CreatedAt);
        }
        finally
        {
            FileLock.Release();
        }

        var inboxMessages = await ai.FetchRecentRepliesAsync(earliestSent, ct);
        var updatesToNotify = new List<ProcurementRequisitionRecord>();
        int updatedCount = 0;

        await FileLock.WaitAsync(ct);
        try
        {
            var records = await ReadAllStaticAsync(path, ct);
            foreach (var rec in records.Where(r => r.EmailSent && (specificId == null || r.Id == specificId.Value)))
            {
                if (string.Equals(rec.Status, "Completed", StringComparison.OrdinalIgnoreCase))
                    continue;

                if (specificId == null &&
                    !string.Equals(rec.Status, "Pending", StringComparison.OrdinalIgnoreCase) &&
                    !string.Equals(rec.Status, "EmailSent", StringComparison.OrdinalIgnoreCase))
                    continue;

                rec.LastCheckedAt = DateTime.UtcNow;

                var matchingReplies = inboxMessages
                    .Where(m => ai.IsMatchForRequisition(m, rec.RequisitionNumber, rec.CompanyEmail, rec.CompanyName, rec.EmailSentAt ?? rec.CreatedAt))
                    .OrderByDescending(m => m.SentUtc)
                    .ToList();

                if (matchingReplies.Count == 0)
                {
                    if (string.IsNullOrWhiteSpace(rec.AiReplyStatus))
                        rec.AiReplyStatus = "Pending";
                    if (string.IsNullOrWhiteSpace(rec.AiReplySummary))
                        rec.AiReplySummary = "No supplier reply found in inbox yet (Pending).";
                    continue;
                }

                var latestReply = matchingReplies[0];
                var classification = await ai.ClassifyReplyAsync(
                    latestReply.Subject,
                    latestReply.BodyText,
                    rec.CompanyName,
                    rec.RequisitionNumber,
                    ct);

                var prevStatus = rec.Status;
                rec.AiReplyStatus = classification.Decision;
                rec.AiReplyConfidence = classification.Confidence;
                rec.AiReplySummary = classification.Summary;
                rec.AiEngine = classification.Engine;
                rec.SupplierReplyFrom = latestReply.FromEmail;
                rec.SupplierReplySubject = latestReply.Subject;
                var cleanSnippet = ProcurementReplyAiService.StripQuotedReplyHistory(latestReply.BodyText);
                rec.SupplierReplySnippet = cleanSnippet.Length > 280 ? cleanSnippet[..280] + "..." : cleanSnippet;
                rec.SupplierReplyAt = latestReply.SentUtc;
                rec.Status = classification.Decision;

                if (!string.Equals(prevStatus, rec.Status, StringComparison.OrdinalIgnoreCase) &&
                    (rec.Status == "Approved" || rec.Status == "Rejected"))
                {
                    updatesToNotify.Add(rec);
                }
                updatedCount++;
            }

            await WriteAllStaticAsync(path, records, ct);
            var sentRecords = records.Where(r => r.EmailSent).OrderByDescending(r => r.CreatedAt).ToList();

            foreach (var changed in updatesToNotify)
            {
                await NotifyDecisionChangeAsync(sp, changed, ct);
            }

            if (updatedCount > 0)
            {
                var hub = sp.GetRequiredService<IHubContext<NotificationHub>>();
                await hub.Clients.All.SendAsync("EntityChanged", new
                {
                    EntityType = "ProcurementRequisition",
                    Action = "updated",
                    EntityId = specificId ?? Guid.Empty,
                    Timestamp = DateTime.UtcNow
                }, ct);
            }

            var msg = updatedCount > 0
                ? $"AI checked {candidates.Count} requisition(s) and updated {updatedCount} from supplier email replies."
                : $"AI checked {candidates.Count} requisition(s); no new supplier replies found yet.";
            logger.LogInformation("Procurement reply check: {Msg}", msg);
            return new ReplyCheckSummary(candidates.Count, updatedCount, sentRecords, msg);
        }
        finally
        {
            FileLock.Release();
        }
    }

    private static async Task NotifyDecisionChangeAsync(IServiceProvider sp, ProcurementRequisitionRecord rec, CancellationToken ct)
    {
        try
        {
            var context = sp.GetRequiredService<IApplicationDbContext>();
            var userManager = sp.GetRequiredService<UserManager<ApplicationUser>>();
            var hub = sp.GetRequiredService<IHubContext<NotificationHub>>();
            var msg = $"Supplier {rec.CompanyName} reply for {rec.RequisitionNumber} classified by AI as {rec.Status}: {rec.AiReplySummary}";

            var admins = await userManager.GetUsersInRoleAsync("Admin");
            var managers = await userManager.GetUsersInRoleAsync("Manager");
            var adminUserIds = admins.Concat(managers).Select(u => u.Id).Distinct().ToList();

            foreach (var uidStr in adminUserIds)
            {
                if (Guid.TryParse(uidStr, out var uid))
                {
                    context.Notifications.Add(new Notification(uid, msg));
                }
            }
            if (adminUserIds.Count > 0)
            {
                await context.SaveChangesAsync(ct);
            }

            await hub.Clients.All.SendAsync("ReceiveNotification", new
            {
                id = Guid.NewGuid(),
                message = msg,
                type = rec.Status == "Approved" ? "success" : "warning",
                sentDate = DateTime.UtcNow
            }, ct);

            await hub.Clients.All.SendAsync("EntityChanged", new
            {
                EntityType = "ProcurementRequisition",
                Action = "updated",
                EntityId = rec.Id,
                Timestamp = DateTime.UtcNow
            }, ct);
        }
        catch
        {
            // Non-critical notification failure should not fail email check
        }
    }

    private static string BuildDefaultLetterText(
        string reqNumber,
        string companyName,
        string contactPerson,
        List<ProcurementRequisitionItemDto> items,
        string notes,
        string senderName)
    {
        var sb = new StringBuilder();
        sb.AppendLine($"Date: {DateTime.UtcNow:MMMM dd, yyyy}");
        sb.AppendLine($"Reference: {reqNumber}");
        sb.AppendLine($"To: {(string.IsNullOrWhiteSpace(contactPerson) ? "Procurement / Sales Department" : contactPerson)}");
        sb.AppendLine($"Company: {companyName}");
        sb.AppendLine();
        sb.AppendLine($"Subject: Formal Purchase Requisition & Restock Order ({reqNumber})");
        sb.AppendLine();
        sb.AppendLine($"Dear {companyName} Team,");
        sb.AppendLine();
        sb.AppendLine("We are pleased to submit this formal procurement requisition for the replenishment of low-stock inventory items as detailed below:");
        sb.AppendLine();
        for (var i = 0; i < items.Count; i++)
        {
            var it = items[i];
            sb.AppendLine($"{i + 1}. {it.ItemName} (SKU: {it.SKU}) - Quantity: {it.RequestedQty} {it.UnitOfMeasure}");
        }
        sb.AppendLine();
        if (!string.IsNullOrWhiteSpace(notes))
        {
            sb.AppendLine($"Additional Remarks: {notes}");
            sb.AppendLine();
        }
        sb.AppendLine("Please confirm availability, unit pricing, and expected delivery schedule at your earliest convenience.");
        sb.AppendLine();
        sb.AppendLine("Sincerely,");
        sb.AppendLine(senderName);
        sb.AppendLine("Property & Asset Management System (PAS)");
        return sb.ToString();
    }

    private static string BuildHtmlEmail(ProcurementRequisitionRecord record, string letterText)
    {
        var encodedLetter = WebUtility.HtmlEncode(letterText).Replace("\r\n", "<br/>").Replace("\n", "<br/>");
        var rows = new StringBuilder();
        foreach (var item in record.Items)
        {
            rows.Append($"<tr><td style='padding:8px;border:1px solid #cbd5e1;'>{WebUtility.HtmlEncode(item.ItemName)}</td>" +
                        $"<td style='padding:8px;border:1px solid #cbd5e1;'>{WebUtility.HtmlEncode(item.SKU)}</td>" +
                        $"<td style='padding:8px;border:1px solid #cbd5e1;'>{item.RequestedQty} {WebUtility.HtmlEncode(item.UnitOfMeasure)}</td></tr>");
        }

        return $@"
<div style='font-family:Arial,Helvetica,sans-serif;max-width:720px;margin:0 auto;color:#1e293b;line-height:1.55;'>
  <div style='background:#0f172a;color:#ffffff;padding:18px 24px;border-radius:8px 8px 0 0;'>
    <h2 style='margin:0;font-size:18px;'>Formal Purchase Requisition Letter</h2>
    <p style='margin:4px 0 0;font-size:13px;color:#cbd5e1;'>Reference: {WebUtility.HtmlEncode(record.RequisitionNumber)} &bull; To: {WebUtility.HtmlEncode(record.CompanyName)}</p>
  </div>
  <div style='padding:22px 24px;border:1px solid #e2e8f0;border-top:none;border-radius:0 0 8px 8px;'>
    <p style='margin-top:0;'>{encodedLetter}</p>
    <table style='width:100%;border-collapse:collapse;margin-top:16px;font-size:13px;'>
      <thead>
        <tr style='background:#f1f5f9;text-align:left;'>
          <th style='padding:8px;border:1px solid #cbd5e1;'>Item</th>
          <th style='padding:8px;border:1px solid #cbd5e1;'>SKU</th>
          <th style='padding:8px;border:1px solid #cbd5e1;'>Requested Qty</th>
        </tr>
      </thead>
      <tbody>{rows}</tbody>
    </table>
  </div>
</div>";
    }
}
