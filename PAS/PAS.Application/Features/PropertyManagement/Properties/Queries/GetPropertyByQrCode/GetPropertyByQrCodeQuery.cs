using Application.Features.PropertyManagement.Properties.Dtos;
using AutoMapper;
using MediatR;
using Microsoft.EntityFrameworkCore;

namespace Application.Features.PropertyManagement.Properties.Queries.GetPropertyByQrCode;

public record GetPropertyByQrCodeQuery(string Code) : IRequest<Result<PropertyDto>>;

public class GetPropertyByQrCodeHandler : IRequestHandler<GetPropertyByQrCodeQuery, Result<PropertyDto>>
{
    private readonly IApplicationDbContext _context;
    private readonly IMapper _mapper;

    public GetPropertyByQrCodeHandler(IApplicationDbContext context, IMapper mapper)
    {
        _context = context;
        _mapper = mapper;
    }

    public async Task<Result<PropertyDto>> Handle(GetPropertyByQrCodeQuery request, CancellationToken cancellationToken)
    {
        var code = (request.Code ?? string.Empty).Trim();
        if (string.IsNullOrWhiteSpace(code))
        {
            return Result<PropertyDto>.Failure("QR/Barcode value cannot be empty.");
        }

        var property = await _context.Properties
            .Include(p => p.PropertyType)
            .Include(p => p.PropertyCategory)
            .Include(p => p.Location)
            .Include(p => p.SafetyBox)
            .AsNoTracking()
            .FirstOrDefaultAsync(p => !p.IsDeleted &&
                (p.QrCode == code || p.TagNumber == code || p.SerialNumber == code), cancellationToken);

        if (property == null)
        {
            return Result<PropertyDto>.Failure($"No property found matching code '{code}'.");
        }

        return Result<PropertyDto>.Success(_mapper.Map<PropertyDto>(property));
    }
}
