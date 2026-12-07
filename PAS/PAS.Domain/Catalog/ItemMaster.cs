using System;
using System.Collections.Generic;
using Domain.Common;
using Domain.Requisition;
using Domain.Storage;

namespace Domain.Catalog
{
    public class ItemMaster : BaseEntity
    {
        public string SKU { get; private set; }

        public string ItemName { get; private set; }

        public Guid CategoryId { get; private set; }

        public string UnitOfMeasure { get; private set; }

        public bool RequiresInspection { get; private set; }

        public int MinStockLevel { get; private set; }

        public decimal UnitPrice { get; private set; }

        public string Status { get; private set; } = "Active";

        /// <summary>
        /// The QR code payload for this item. If the company provides one (barcode/QR on package),
        /// it is stored here. Otherwise the system auto-generates one from the item's ID + SKU.
        /// </summary>
        public string? QrCode { get; private set; }

        public Category Category { get; private set; }

        public ICollection<InventoryStock> InventoryStocks { get; private set; } = new List<InventoryStock>();

        public ICollection<SR_Detail> ServiceRequestDetails { get; private set; } = new List<SR_Detail>();

        private ItemMaster()
        {
        }

        public ItemMaster(string sku, string itemName, Guid categoryId, string uom, bool inspection, int minStock, decimal unitPrice = 0m, string status = "Active", string? qrCode = null)
        {
            SKU = sku;
            ItemName = itemName;
            CategoryId = categoryId;
            UnitOfMeasure = uom;
            RequiresInspection = inspection;
            MinStockLevel = minStock;
            UnitPrice = unitPrice;
            Status = status;
            // If company QR code not provided, auto-generate a unique system QR payload
            QrCode = string.IsNullOrWhiteSpace(qrCode)
                ? $"PAS:{sku}:{Guid.NewGuid():N}"
                : qrCode;
        }

        public ItemMaster(Guid id, string sku, string itemName, Guid categoryId, string uom, bool inspection, int minStock, decimal unitPrice = 0m, string status = "Active", string? qrCode = null)
            : this(sku, itemName, categoryId, uom, inspection, minStock, unitPrice, status, qrCode)
        {
            Id = id;
        }

        /// <summary>
        /// Allows updating or replacing the QR code (e.g., when company provides their own barcode/QR later).
        /// If <paramref name="qrCode"/> is null/empty, a new system QR code is auto-generated.
        /// </summary>
        public void SetQrCode(string? qrCode)
        {
            QrCode = string.IsNullOrWhiteSpace(qrCode)
                ? $"PAS:{SKU}:{Guid.NewGuid():N}"
                : qrCode;
        }
    }
}