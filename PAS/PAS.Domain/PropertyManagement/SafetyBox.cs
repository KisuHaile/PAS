using System;
using System.Collections.Generic;
using Domain.Common;

namespace Domain.PropertyManagement
{
    public class SafetyBox : BaseEntity
    {
        public string BoxNumber { get; private set; }

        public int TotalShelves { get; private set; }

        public Guid LocationId { get; private set; }

        public string? Description { get; private set; }

        public bool KeyCardRequired { get; private set; }

        public bool BiometricAccess { get; private set; }

        public bool CctvMonitored { get; private set; }

        public bool Access247 { get; private set; }

        public string? AccessCode { get; private set; }

        public PropertyLocation Location { get; private set; }

        public ICollection<Property> Properties { get; private set; } = new List<Property>();

        public ICollection<SafetyBoxShelf> Shelves { get; private set; } = new List<SafetyBoxShelf>();

        private SafetyBox()
        {
        }

        public SafetyBox(
            string boxNumber,
            int shelves,
            Guid locationId,
            string? description = null,
            bool keyCardRequired = false,
            bool biometricAccess = false,
            bool cctvMonitored = false,
            bool access247 = false,
            string? accessCode = null)
        {
            BoxNumber = boxNumber;
            TotalShelves = shelves;
            LocationId = locationId;
            Description = description;
            KeyCardRequired = keyCardRequired;
            BiometricAccess = biometricAccess;
            CctvMonitored = cctvMonitored;
            Access247 = access247;
            AccessCode = accessCode;
        }

        public void Update(
            string boxNumber,
            int totalShelves,
            Guid locationId,
            string? description,
            bool keyCardRequired,
            bool biometricAccess,
            bool cctvMonitored,
            bool access247,
            string? accessCode)
        {
            BoxNumber = boxNumber;
            TotalShelves = totalShelves;
            LocationId = locationId;
            Description = description;
            KeyCardRequired = keyCardRequired;
            BiometricAccess = biometricAccess;
            CctvMonitored = cctvMonitored;
            Access247 = access247;
            AccessCode = accessCode;
            MarkUpdated();
        }
    }
}
