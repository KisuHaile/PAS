using System.Collections.Generic;
using Domain.Common;

namespace Domain.PropertyManagement
{
    public class PropertyLocation : BaseEntity
    {
        public string Name { get; private set; }

        public string LocationType { get; private set; }

        public bool IsActive { get; private set; } = true;

        public ICollection<Property> Properties { get; private set; } = new List<Property>();

        public ICollection<SafetyBox> SafetyBoxes { get; private set; } = new List<SafetyBox>();

        private PropertyLocation()
        {
        }

        public PropertyLocation(string name, string type, bool isActive = true)
        {
            Name = name;
            LocationType = type;
            IsActive = isActive;
        }

        public void Update(string name, string type, bool isActive)
        {
            Name = name;
            LocationType = type;
            IsActive = isActive;
        }

        public void SetActive(bool isActive)
        {
            IsActive = isActive;
        }
    }
}