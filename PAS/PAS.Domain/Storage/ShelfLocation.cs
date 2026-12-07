using System;
using Domain.Common;

namespace Domain.Storage
{
    public class ShelfLocation : BaseEntity
    {
        public Guid WarehouseId { get; private set; }

        public string Aisle { get; private set; }

        public string Rack { get; private set; }

        public string ShelfNumber { get; private set; }

        public string QRCodeValue { get; private set; }

        public string? Zone { get; private set; }

        public string? BinType { get; private set; }

        public bool IsActive { get; private set; } = true;

        public int Capacity { get; private set; } = 100;

        public Warehouse? Warehouse { get; private set; }

        public ICollection<InventoryStock> InventoryStocks { get; private set; } = new List<InventoryStock>();

        private ShelfLocation()
        {
        }

        public ShelfLocation(string aisle, string rack, string shelf, string? qrCode = null)
        {
            Aisle = aisle;
            Rack = rack;
            ShelfNumber = shelf;
            QRCodeValue = qrCode ?? $"QR-{aisle}-{rack}-{shelf}";
        }

        public ShelfLocation(Guid warehouseId, string aisle, string rack, string shelf, string? qrCode = null)
        {
            WarehouseId = warehouseId;
            Aisle = aisle;
            Rack = rack;
            ShelfNumber = shelf;
            QRCodeValue = qrCode ?? $"QR-{aisle}-{rack}-{shelf}";
        }

        public ShelfLocation(Guid id, Guid warehouseId, string aisle, string rack, string shelf, string? qrCode = null)
            : this(warehouseId, aisle, rack, shelf, qrCode)
        {
            Id = id;
            QRCodeValue = qrCode ?? $"QR-{aisle}-{rack}-{shelf}";
        }

        public void SetCapacity(int capacity)
        {
            Capacity = capacity > 0 ? capacity : 100;
            MarkUpdated();
        }
    }
}