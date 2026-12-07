using Application.Common.Mappings;
using AutoMapper;

namespace Application.Features.PropertyManagement.SafetyBoxes.Dtos;

public class SafetyBoxDto : IMapFrom<SafetyBox>
{
    public Guid Id { get; set; }
    public string BoxNumber { get; set; } = string.Empty;
    public int TotalShelves { get; set; }
    public Guid LocationId { get; set; }
    public string LocationName { get; set; } = string.Empty;
    public string? Description { get; set; }
    public bool KeyCardRequired { get; set; }
    public bool BiometricAccess { get; set; }
    public bool CctvMonitored { get; set; }
    public bool Access247 { get; set; }
    public string? AccessCode { get; set; }
    public int OccupiedShelves { get; set; }
    public int PropertiesCount { get; set; }

    public void Mapping(Profile profile)
    {
        profile.CreateMap<SafetyBox, SafetyBoxDto>()
            .ForMember(d => d.LocationName, opt => opt.MapFrom(s => s.Location != null ? s.Location.Name : string.Empty))
            .ForMember(d => d.OccupiedShelves, opt => opt.MapFrom(s =>
                s.Shelves.Any(sh => sh.Properties.Any(p => !p.IsDeleted))
                    ? s.Shelves.Count(sh => sh.Properties.Any(p => !p.IsDeleted))
                    : (s.Properties.Count(p => !p.IsDeleted) > s.TotalShelves
                        ? s.TotalShelves
                        : s.Properties.Count(p => !p.IsDeleted))))
            .ForMember(d => d.PropertiesCount, opt => opt.MapFrom(s => s.Properties.Count(p => !p.IsDeleted)));
    }
}