using Domain.Storage;
using Microsoft.EntityFrameworkCore;
using Persistence.Context;

namespace Persistence.Seed
{
    /// <summary>
    /// Seeds one warehouse, three shelf locations (Electronics, Furniture, Stationery),
    /// and an InventoryStock row for every seeded ItemMaster so that the
    /// Create-Request form shows real available quantities instead of "Out of Stock".
    /// </summary>
    public static class InventoryStockSeed
    {
        public static async Task SeedAsync(ApplicationDbContext context)
        {
            // ── 1. Ensure a default warehouse exists ─────────────────────────
            var warehouse = await context.Warehouses
                .FirstOrDefaultAsync(w => w.LocationCode == "WH-MAIN");

            if (warehouse == null)
            {
                warehouse = new Warehouse("Main Warehouse", "WH-MAIN");
                await context.Warehouses.AddAsync(warehouse);
                await context.SaveChangesAsync();
            }

            // Re-fetch to get the generated Id
            warehouse = await context.Warehouses
                .FirstAsync(w => w.LocationCode == "WH-MAIN");

            // ── 2. Ensure three shelf locations (one per category zone) ───────
            var shelfElec = await GetOrCreateShelf(context, warehouse.Id, "A", "R1", "S1");
            var shelfFurn = await GetOrCreateShelf(context, warehouse.Id, "B", "R1", "S1");
            var shelfStat = await GetOrCreateShelf(context, warehouse.Id, "C", "R1", "S1");

            // ── 3. Map SKU prefixes → shelf ───────────────────────────────────
            var shelfForPrefix = new Dictionary<string, ShelfLocation>(StringComparer.OrdinalIgnoreCase)
            {
                { "ELEC", shelfElec },
                { "FURN", shelfFurn },
                { "STAT", shelfStat },
            };

            // ── 4. Default quantities per category ────────────────────────────
            var qtyForPrefix = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase)
            {
                { "ELEC", 20 },
                { "FURN", 10 },
                { "STAT", 50 },
            };

            // ── 5. Load active items that do not have a stock row yet ─────────
            var items = await context.ItemMasters
                .Where(i => !i.IsDeleted && i.Status == "Active")
                .ToListAsync();

            var stockedItemIds = await context.InventoryStocks
                .Where(s => !s.IsDeleted)
                .Select(s => s.ItemId)
                .ToHashSetAsync();

            var stockRows = new List<InventoryStock>();

            foreach (var item in items.Where(i => !stockedItemIds.Contains(i.Id)))
            {
                // Determine prefix (first 4 chars: ELEC / FURN / STAT)
                var prefix = item.SKU.Length >= 4 ? item.SKU[..4].ToUpper() : "STAT";
                var shelf  = shelfForPrefix.GetValueOrDefault(prefix, shelfStat);
                var qty    = qtyForPrefix.GetValueOrDefault(prefix, 20);

                stockRows.Add(new InventoryStock(item.Id, shelf.Id, qty));
            }

            if (stockRows.Count > 0)
            {
                await context.InventoryStocks.AddRangeAsync(stockRows);
                await context.SaveChangesAsync();
            }
        }

        // ── Helper: get or create a shelf ─────────────────────────────────────
        private static async Task<ShelfLocation> GetOrCreateShelf(
            ApplicationDbContext context,
            Guid warehouseId,
            string aisle,
            string rack,
            string shelf)
        {
            var existing = await context.ShelfLocations
                .FirstOrDefaultAsync(s =>
                    s.WarehouseId == warehouseId &&
                    s.Aisle == aisle &&
                    s.Rack == rack &&
                    s.ShelfNumber == shelf);

            if (existing != null)
                return existing;

            var newShelf = new ShelfLocation(warehouseId, aisle, rack, shelf);
            await context.ShelfLocations.AddAsync(newShelf);
            await context.SaveChangesAsync();

            return await context.ShelfLocations
                .FirstAsync(s =>
                    s.WarehouseId == warehouseId &&
                    s.Aisle == aisle &&
                    s.Rack == rack &&
                    s.ShelfNumber == shelf);
        }
    }
}
