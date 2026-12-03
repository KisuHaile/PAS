namespace Application.Common.Models;

public class FileStorageSettings
{
    public string Provider { get; set; } = "Local";

    public string LocalPath { get; set; } = string.Empty;

    public string BaseUrl { get; set; } = string.Empty;

    // Backward compatibility
    public string StoragePath
    {
        get => LocalPath;
        set => LocalPath = value;
    }

    public long MaxFileSizeBytes { get; set; } = 10 * 1024 * 1024;

    public List<string> AllowedExtensions { get; set; } = new()
    {
        ".pdf", ".jpg", ".jpeg", ".png", ".gif", ".bmp",
        ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx",
        ".txt", ".rtf", ".csv"
    };

    public bool UseAzureStorage { get; set; } = false;

    public string AzureStorageConnectionString { get; set; } = string.Empty;

    public string AzureContainerName { get; set; } = "pas-documents";

    public bool UseAwsS3 { get; set; } = false;
    public string AwsS3BucketName { get; set; } = string.Empty;
    public string AwsRegion { get; set; } = string.Empty;
    public string AwsAccessKey { get; set; } = string.Empty;
    public string AwsSecretKey { get; set; } = string.Empty;

    public Dictionary<string, string> DocumentCategories { get; set; } = new()
    {
        { "PurchaseOrder", "purchase-orders" },
        { "Invoice", "invoices" },
        { "InspectionReport", "inspection-reports" },
        { "ReceivingNote", "receiving-notes" },
        { "IssueVoucher", "issue-vouchers" },
        { "ReturnNote", "return-notes" },
        { "TransferNote", "transfer-notes" },
        { "DisposalMinutes", "disposal-minutes" },
        { "CommitteeMinutes", "committee-minutes" },
        { "PropertyTag", "property-tags" },
        { "AnnualInventory", "annual-inventory" },
        { "AuditEvidence", "audit-evidence" },
        { "ComplianceCertificate", "compliance-certificates" },
        { "Other", "other" }
    };

    public string NamingPattern { get; set; } = "{category}/{year}/{month}/{guid}_{originalName}";

    public bool CreateThumbnails { get; set; } = true;
    public int ThumbnailSize { get; set; } = 200;
    public bool CompressFiles { get; set; } = false;
    public int TempFileRetentionDays { get; set; } = 7;
    public bool ScanForViruses { get; set; } = false;
    public string VirusScanEndpoint { get; set; } = string.Empty;
    public string CdnEndpoint { get; set; } = string.Empty;
    public bool RequireAuthenticationForDownload { get; set; } = true;
}
