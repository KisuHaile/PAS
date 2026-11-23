using Domain.Catalog;
using Microsoft.EntityFrameworkCore;
using Persistence.Context;

namespace Persistence.Seed
{
    public static class ItemMasterSeed
    {
        public static async Task SeedAsync(ApplicationDbContext context)
        {
            // Only seed if no items exist
            if (await context.ItemMasters.AnyAsync())
                return;

            // Ensure categories exist first
            var electronics = await context.Categories.FirstOrDefaultAsync(c => c.Name == "Electronics");
            var furniture   = await context.Categories.FirstOrDefaultAsync(c => c.Name == "Furniture");
            var stationery  = await context.Categories.FirstOrDefaultAsync(c => c.Name == "Stationery");

            // Create any missing categories inline
            if (electronics == null)
            {
                electronics = new Category("Electronics", "Electronic items and devices");
                await context.Categories.AddAsync(electronics);
            }
            if (furniture == null)
            {
                furniture = new Category("Furniture", "Office furniture and fittings");
                await context.Categories.AddAsync(furniture);
            }
            if (stationery == null)
            {
                stationery = new Category("Stationery", "Office stationery and supplies");
                await context.Categories.AddAsync(stationery);
            }
            await context.SaveChangesAsync();

            // Re-fetch to get IDs
            electronics = await context.Categories.FirstAsync(c => c.Name == "Electronics");
            furniture   = await context.Categories.FirstAsync(c => c.Name == "Furniture");
            stationery  = await context.Categories.FirstAsync(c => c.Name == "Stationery");

            var items = new List<ItemMaster>
            {
                // ── Electronics ──────────────────────────────────────────────
                new ItemMaster("ELEC-001", "Laptop Computer",          electronics.Id, "PCS",  true,  5,  850.00m),
                new ItemMaster("ELEC-002", "Desktop Computer",         electronics.Id, "PCS",  true,  3,  650.00m),
                new ItemMaster("ELEC-003", "Monitor (24-inch)",        electronics.Id, "PCS",  false, 5,  200.00m),
                new ItemMaster("ELEC-004", "Wireless Keyboard",        electronics.Id, "PCS",  false, 10, 35.00m),
                new ItemMaster("ELEC-005", "Wireless Mouse",           electronics.Id, "PCS",  false, 10, 25.00m),
                new ItemMaster("ELEC-006", "USB Hub (4-Port)",         electronics.Id, "PCS",  false, 15, 18.00m),
                new ItemMaster("ELEC-007", "Headset with Microphone",  electronics.Id, "PCS",  false, 8,  55.00m),
                new ItemMaster("ELEC-008", "Webcam (HD 1080p)",        electronics.Id, "PCS",  false, 8,  45.00m),
                new ItemMaster("ELEC-009", "Network Switch (8-Port)",  electronics.Id, "PCS",  true,  2,  120.00m),
                new ItemMaster("ELEC-010", "UPS Power Backup",         electronics.Id, "PCS",  true,  3,  135.00m),
                new ItemMaster("ELEC-011", "Projector",                electronics.Id, "PCS",  true,  2,  480.00m),
                new ItemMaster("ELEC-012", "Laser Printer",            electronics.Id, "PCS",  true,  2,  320.00m),
                new ItemMaster("ELEC-013", "Scanner (Flatbed A4)",     electronics.Id, "PCS",  true,  2,  175.00m),
                new ItemMaster("ELEC-014", "External Hard Drive 1TB",  electronics.Id, "PCS",  false, 10, 65.00m),
                new ItemMaster("ELEC-015", "USB Flash Drive 64GB",     electronics.Id, "PCS",  false, 20, 12.00m),

                // ── Furniture ─────────────────────────────────────────────────
                new ItemMaster("FURN-001", "Office Desk",              furniture.Id,   "PCS",  false, 3,  250.00m),
                new ItemMaster("FURN-002", "Ergonomic Office Chair",   furniture.Id,   "PCS",  false, 5,  180.00m),
                new ItemMaster("FURN-003", "Filing Cabinet (3-drawer)",furniture.Id,   "PCS",  false, 3,  150.00m),
                new ItemMaster("FURN-004", "Bookshelf (5-tier)",       furniture.Id,   "PCS",  false, 2,  120.00m),
                new ItemMaster("FURN-005", "Conference Table",         furniture.Id,   "PCS",  false, 1,  550.00m),
                new ItemMaster("FURN-006", "Visitor Chair",            furniture.Id,   "PCS",  false, 10, 60.00m),
                new ItemMaster("FURN-007", "Whiteboard (120x90cm)",    furniture.Id,   "PCS",  false, 3,  85.00m),
                new ItemMaster("FURN-008", "Notice Board",             furniture.Id,   "PCS",  false, 3,  40.00m),
                new ItemMaster("FURN-009", "Locker Cabinet",           furniture.Id,   "PCS",  false, 2,  200.00m),
                new ItemMaster("FURN-010", "Standing Desk",            furniture.Id,   "PCS",  false, 2,  380.00m),

                // ── Stationery ────────────────────────────────────────────────
                new ItemMaster("STAT-001", "A4 Copy Paper (Ream 500)", stationery.Id,  "REAM", false, 50, 6.50m),
                new ItemMaster("STAT-002", "Ballpoint Pens (Box 50)", stationery.Id,  "BOX",  false, 20, 8.00m),
                new ItemMaster("STAT-003", "Highlighters (Set of 5)",  stationery.Id,  "SET",  false, 15, 4.50m),
                new ItemMaster("STAT-004", "Staplers",                 stationery.Id,  "PCS",  false, 10, 7.00m),
                new ItemMaster("STAT-005", "Staple Pins (Box)",        stationery.Id,  "BOX",  false, 30, 2.50m),
                new ItemMaster("STAT-006", "Sticky Notes (Pack of 5)", stationery.Id,  "PACK", false, 25, 3.50m),
                new ItemMaster("STAT-007", "Envelopes A4 (Box 50)",   stationery.Id,  "BOX",  false, 15, 5.00m),
                new ItemMaster("STAT-008", "File Folders (Box 50)",   stationery.Id,  "BOX",  false, 20, 9.00m),
                new ItemMaster("STAT-009", "Ring Binders A4",          stationery.Id,  "PCS",  false, 25, 4.00m),
                new ItemMaster("STAT-010", "Scissors",                 stationery.Id,  "PCS",  false, 10, 3.00m),
                new ItemMaster("STAT-011", "Tape Dispenser",           stationery.Id,  "PCS",  false, 10, 5.00m),
                new ItemMaster("STAT-012", "Correction Fluid",         stationery.Id,  "PCS",  false, 20, 2.00m),
                new ItemMaster("STAT-013", "Calculator (Desktop)",     stationery.Id,  "PCS",  false, 8,  15.00m),
                new ItemMaster("STAT-014", "Rubber Bands (Box)",       stationery.Id,  "BOX",  false, 15, 1.50m),
                new ItemMaster("STAT-015", "Paper Clips (Box 100)",    stationery.Id,  "BOX",  false, 20, 1.00m),
            };

            await context.ItemMasters.AddRangeAsync(items);
            await context.SaveChangesAsync();
        }
    }
}
