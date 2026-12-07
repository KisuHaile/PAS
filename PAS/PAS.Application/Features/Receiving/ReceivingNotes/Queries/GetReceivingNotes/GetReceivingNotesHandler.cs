using Application.Features.Receiving.ReceivingNotes.Dtos;
using AutoMapper;
using MediatR;

namespace Application.Features.Receiving.ReceivingNotes.Queries;

public class GetReceivingNotesQueryHandler : IRequestHandler<GetReceivingNotesQuery, Result<PaginatedList<ReceivingNoteListDto>>>
{
    private readonly IApplicationDbContext _context;
    private readonly IMapper _mapper;

    public GetReceivingNotesQueryHandler(IApplicationDbContext context, IMapper mapper)
    {
        _context = context;
        _mapper = mapper;
    }

    public async Task<Result<PaginatedList<ReceivingNoteListDto>>> Handle(GetReceivingNotesQuery request, CancellationToken cancellationToken)
    {
        var query = _context.ReceivingNotes
            .Include(r => r.Supplier)
            .Include(r => r.InspectionLog)
            .Where(r => !r.IsDeleted)
            .AsNoTracking();

        // Apply filters
        if (!string.IsNullOrWhiteSpace(request.Status))
        {
            query = query.Where(r => r.Status == request.Status);
        }

        if (request.SupplierId.HasValue)
        {
            query = query.Where(r => r.SupplierId == request.SupplierId);
        }

        if (request.ReceivedById.HasValue)
        {
            query = query.Where(r => r.ReceivedById == request.ReceivedById);
        }

        if (request.FromDate.HasValue)
        {
            query = query.Where(r => r.ReceivedDate >= request.FromDate);
        }

        if (request.ToDate.HasValue)
        {
            query = query.Where(r => r.ReceivedDate <= request.ToDate);
        }

        if (request.HasInspection.HasValue)
        {
            if (request.HasInspection.Value)
                query = query.Where(r => r.InspectionLog != null);
            else
                query = query.Where(r => r.InspectionLog == null);
        }

        if (!string.IsNullOrWhiteSpace(request.SearchTerm))
        {
            query = query.Where(r =>
                r.GRNNumber.Contains(request.SearchTerm) ||
                (r.Supplier != null && r.Supplier.SupplierName.Contains(request.SearchTerm)) ||
                (r.PONumber != null && r.PONumber.Contains(request.SearchTerm)) ||
                (r.InvoiceNumber != null && r.InvoiceNumber.Contains(request.SearchTerm)));
        }

        var projectedQuery = query.Select(r => new ReceivingNoteListDto
        {
            Id = r.Id,
            GRNNumber = r.GRNNumber,
            SupplierName = r.Supplier != null ? r.Supplier.SupplierName : string.Empty,
            PONumber = r.PONumber,
            ReceivedDate = r.ReceivedDate,
            Status = r.Status,
            ReceivedBy = string.Empty,
            ItemCount = r.Items.Any()
          ? r.Items.Count
          : _context.StockLedgers.Count(s =>
              s.ReferenceId == r.Id &&
              (s.TransactionType == "RECEIVED_PENDING_INSPECTION" || s.TransactionType == "RECEIVED")),
            TotalQuantity = r.Items.Any()
          ? r.Items.Sum(i => i.Quantity)
          : _context.StockLedgers
              .Where(s =>
                  s.ReferenceId == r.Id &&
                  (s.TransactionType == "RECEIVED_PENDING_INSPECTION" || s.TransactionType == "RECEIVED"))
              .Sum(s => (int?)s.QuantityChange) ?? 0,
            TotalValue = r.Items.Any()
          ? r.Items.Sum(i => i.Quantity * i.UnitPrice)
          : _context.StockLedgers
              .Where(s =>
                  s.ReferenceId == r.Id &&
                  (s.TransactionType == "RECEIVED_PENDING_INSPECTION" || s.TransactionType == "RECEIVED"))
              .Sum(s => (decimal?)(s.QuantityChange * (s.Item != null ? s.Item.UnitPrice : 100m))) ?? 0m,
            HasInspection = r.InspectionLog != null
        });

        var paginatedNotes = await projectedQuery
            .OrderByDescending(r => r.ReceivedDate)
            .PaginatedListAsync(request.PageNumber, request.PageSize);

        return Result<PaginatedList<ReceivingNoteListDto>>.Success(paginatedNotes);
    }
}
