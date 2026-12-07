using Microsoft.AspNetCore.SignalR;
using PAS.API.Controllers;
using PAS.API.Hubs;

namespace PAS.API.BackgroundServices;

/// <summary>
/// Periodically checks Gmail IMAP for replies to supplier procurement emails and classifies them via AI.
/// </summary>
public class ProcurementReplyMonitorService : BackgroundService
{
    private readonly IServiceProvider _serviceProvider;
    private readonly ILogger<ProcurementReplyMonitorService> _logger;

    public ProcurementReplyMonitorService(
        IServiceProvider serviceProvider,
        ILogger<ProcurementReplyMonitorService> logger)
    {
        _serviceProvider = serviceProvider;
        _logger = logger;
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        // Delay briefly so API finishes startup migrations cleanly
        await Task.Delay(TimeSpan.FromSeconds(15), stoppingToken);

        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                using var scope = _serviceProvider.CreateScope();
                await ProcurementRequisitionsController.CheckPendingRepliesCoreAsync(
                    scope.ServiceProvider,
                    specificId: null,
                    stoppingToken);
            }
            catch (OperationCanceledException)
            {
                break;
            }
            catch (Exception ex)
            {
                _logger.LogDebug(ex, "Procurement reply monitor cycle encountered a non-fatal error.");
            }

            await Task.Delay(TimeSpan.FromSeconds(45), stoppingToken);
        }
    }
}
