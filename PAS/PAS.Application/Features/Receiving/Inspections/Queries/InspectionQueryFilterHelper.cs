using Domain.Receiving;

namespace Application.Features.Receiving.Inspections.Queries;

internal static class InspectionQueryFilterHelper
{
    public static IQueryable<InspectionLog> ApplyFilters(
        IQueryable<InspectionLog> query,
        Guid? receivingNoteId,
        bool? isPassed,
        Guid? inspectorId,
        DateTime? fromDate,
        DateTime? toDate,
        string? searchTerm)
    {
        if (receivingNoteId.HasValue)
        {
            query = query.Where(i => i.ReceivingNoteId == receivingNoteId);
        }

        if (isPassed.HasValue)
        {
            query = query.Where(i => i.IsPassed == isPassed);
        }

        if (inspectorId.HasValue)
        {
            query = query.Where(i => i.InspectorId == inspectorId);
        }

        if (fromDate.HasValue)
        {
            query = query.Where(i => i.InspectionDate >= fromDate);
        }

        if (toDate.HasValue)
        {
            query = query.Where(i => i.InspectionDate <= toDate);
        }

        if (!string.IsNullOrWhiteSpace(searchTerm))
        {
            var search = searchTerm.Trim();
            query = query.Where(i =>
                (i.ReceivingNote != null && i.ReceivingNote.GRNNumber.Contains(search)) ||
                (i.ReceivingNote != null && i.ReceivingNote.Supplier != null && i.ReceivingNote.Supplier.SupplierName.Contains(search)) ||
                i.DeviationNotes.Contains(search));
        }

        return query;
    }
}
