using System;
using System.Collections.Generic;
using Domain.Common;

namespace Domain.PropertyManagement
{
    public class Property : BaseEntity
    {
        public string TagNumber { get; private set; }

        public string Name { get; private set; }

        public string SerialNumber { get; private set; }

        public Guid PropertyTypeId { get; private set; }

        public Guid? PropertyCategoryId { get; private set; }

        public decimal UnitPrice { get; private set; }

        public int Quantity { get; private set; }

        public DateTime PurchaseDate { get; private set; }

        public Guid LocationId { get; private set; }

        public Guid? SafetyBoxId { get; private set; }

        /// <summary>
        /// QR code / barcode value for the property. Stores a scanned/company QR if provided;
        /// otherwise auto-generated as PAS-PROP:&lt;TagNumber&gt;:&lt;Guid&gt;.
        /// </summary>
        public string? QrCode { get; private set; }

        // Navigation properties
        public PropertyType PropertyType { get; private set; }

        public PropertyCategory PropertyCategory { get; private set; }

        public PropertyLocation Location { get; private set; }

        public SafetyBox SafetyBox { get; private set; }

        public ICollection<DocumentAttachment> Attachments { get; private set; } = new List<DocumentAttachment>();

        public Property(string tagNumber, string name, string serialNumber, Guid propertyTypeId,
            decimal unitPrice, int quantity, DateTime purchaseDate, Guid locationId, Guid? safetyBoxId, Guid? propertyCategoryId = null, string? qrCode = null)
        {
            TagNumber = tagNumber;
            Name = name;
            SerialNumber = serialNumber;
            PropertyTypeId = propertyTypeId;
            PropertyCategoryId = propertyCategoryId;
            UnitPrice = unitPrice;
            Quantity = quantity;
            PurchaseDate = purchaseDate;
            LocationId = locationId;
            SafetyBoxId = safetyBoxId;
            QrCode = string.IsNullOrWhiteSpace(qrCode)
                ? $"PAS-PROP:{tagNumber}:{Guid.NewGuid():N}"
                : qrCode.Trim();
        }

        public void SetQrCode(string? qrCode)
        {
            QrCode = string.IsNullOrWhiteSpace(qrCode)
                ? $"PAS-PROP:{TagNumber}:{Guid.NewGuid():N}"
                : qrCode.Trim();
        }
    }
}