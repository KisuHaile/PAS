namespace PAS.API.Configurations;

public class FileStorageSettings : global::Application.Common.Models.FileStorageSettings
{
}

public class ImageAnalysisSettings
{
    public string Endpoint { get; set; } = string.Empty;
    public string Key { get; set; } = string.Empty;
}
