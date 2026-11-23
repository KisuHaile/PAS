-- ============================================================================
-- Seed Script: Categories, ItemMasters, Warehouse, Shelves, and Inventory Stock
-- This script ensures all items have real available stock and shelf locations
-- so they can be requested by employees without showing "Out of stock".
-- Safe to run multiple times (idempotent).
-- ============================================================================

-- 1. Ensure Categories exist and capture their IDs
IF NOT EXISTS (SELECT 1 FROM Categories WHERE Name = 'Electronics')
    INSERT INTO Categories (Id, Name, Description, CreatedAt, IsDeleted) 
    VALUES (NEWID(), 'Electronics', 'Electronic items and devices', GETUTCDATE(), 0);

IF NOT EXISTS (SELECT 1 FROM Categories WHERE Name = 'Furniture')
    INSERT INTO Categories (Id, Name, Description, CreatedAt, IsDeleted) 
    VALUES (NEWID(), 'Furniture', 'Office furniture and fittings', GETUTCDATE(), 0);

IF NOT EXISTS (SELECT 1 FROM Categories WHERE Name = 'Stationery')
    INSERT INTO Categories (Id, Name, Description, CreatedAt, IsDeleted) 
    VALUES (NEWID(), 'Stationery', 'Office stationery and supplies', GETUTCDATE(), 0);

DECLARE @Electronics UNIQUEIDENTIFIER = (SELECT TOP 1 Id FROM Categories WHERE Name = 'Electronics');
DECLARE @Furniture   UNIQUEIDENTIFIER = (SELECT TOP 1 Id FROM Categories WHERE Name = 'Furniture');
DECLARE @Stationery  UNIQUEIDENTIFIER = (SELECT TOP 1 Id FROM Categories WHERE Name = 'Stationery');

-- 2. Temporary table of items to seed
CREATE TABLE #TempItems (
    SKU NVARCHAR(50),
    ItemName NVARCHAR(100),
    CategoryId UNIQUEIDENTIFIER,
    UnitOfMeasure NVARCHAR(20),
    RequiresInspection BIT,
    MinStockLevel INT,
    UnitPrice DECIMAL(18,2)
);

INSERT INTO #TempItems (SKU, ItemName, CategoryId, UnitOfMeasure, RequiresInspection, MinStockLevel, UnitPrice)
VALUES
-- Electronics
('ELEC-001', 'Laptop Computer',          @Electronics, 'PCS',  1, 5,  850.00),
('ELEC-002', 'Desktop Computer',         @Electronics, 'PCS',  1, 3,  650.00),
('ELEC-003', 'Monitor 24-inch',           @Electronics, 'PCS',  0, 5,  200.00),
('ELEC-004', 'Wireless Keyboard',         @Electronics, 'PCS',  0, 10,  35.00),
('ELEC-005', 'Wireless Mouse',            @Electronics, 'PCS',  0, 10,  25.00),
('ELEC-006', 'USB Hub 4-Port',            @Electronics, 'PCS',  0, 15,  18.00),
('ELEC-007', 'Headset with Microphone',  @Electronics, 'PCS',  0, 8,   55.00),
('ELEC-008', 'Webcam HD 1080p',           @Electronics, 'PCS',  0, 8,   45.00),
('ELEC-009', 'Network Switch 8-Port',     @Electronics, 'PCS',  1, 2,  120.00),
('ELEC-010', 'UPS Power Backup',          @Electronics, 'PCS',  1, 3,  135.00),
('ELEC-011', 'Projector',                 @Electronics, 'PCS',  1, 2,  480.00),
('ELEC-012', 'Laser Printer',             @Electronics, 'PCS',  1, 2,  320.00),
('ELEC-013', 'Scanner Flatbed A4',        @Electronics, 'PCS',  1, 2,  175.00),
('ELEC-014', 'External Hard Drive 1TB',  @Electronics, 'PCS',  0, 10,  65.00),
('ELEC-015', 'USB Flash Drive 64GB',      @Electronics, 'PCS',  0, 20,  12.00),
-- Furniture
('FURN-001', 'Office Desk',               @Furniture,   'PCS',  0, 3,  250.00),
('FURN-002', 'Ergonomic Office Chair',    @Furniture,   'PCS',  0, 5,  180.00),
('FURN-003', 'Filing Cabinet 3-Drawer',  @Furniture,   'PCS',  0, 3,  150.00),
('FURN-004', 'Bookshelf 5-Tier',          @Furniture,   'PCS',  0, 2,  120.00),
('FURN-005', 'Conference Table',          @Furniture,   'PCS',  0, 1,  550.00),
('FURN-006', 'Visitor Chair',             @Furniture,   'PCS',  0, 10,  60.00),
('FURN-007', 'Whiteboard 120x90cm',       @Furniture,   'PCS',  0, 3,   85.00),
('FURN-008', 'Notice Board',              @Furniture,   'PCS',  0, 3,   40.00),
('FURN-009', 'Locker Cabinet',            @Furniture,   'PCS',  0, 2,  200.00),
('FURN-010', 'Standing Desk',             @Furniture,   'PCS',  0, 2,  380.00),
-- Stationery
('STAT-001', 'A4 Copy Paper Ream 500',   @Stationery,  'REAM', 0, 50,   6.50),
('STAT-002', 'Ballpoint Pens Box 50',    @Stationery,  'BOX',  0, 20,   8.00),
('STAT-003', 'Highlighters Set of 5',    @Stationery,  'SET',  0, 15,   4.50),
('STAT-004', 'Staplers',                  @Stationery,  'PCS',  0, 10,   7.00),
('STAT-005', 'Staple Pins Box',           @Stationery,  'BOX',  0, 30,   2.50),
('STAT-006', 'Sticky Notes Pack of 5',   @Stationery,  'PACK', 0, 25,   3.50),
('STAT-007', 'Envelopes A4 Box 50',      @Stationery,  'BOX',  0, 15,   5.00),
('STAT-008', 'File Folders Box 50',      @Stationery,  'BOX',  0, 20,   9.00),
('STAT-009', 'Ring Binders A4',           @Stationery,  'PCS',  0, 25,   4.00),
('STAT-010', 'Scissors',                  @Stationery,  'PCS',  0, 10,   3.00),
('STAT-011', 'Tape Dispenser',            @Stationery,  'PCS',  0, 10,   5.00),
('STAT-012', 'Correction Fluid',          @Stationery,  'PCS',  0, 20,   2.00),
('STAT-013', 'Calculator Desktop',        @Stationery,  'PCS',  0, 8,   15.00),
('STAT-014', 'Rubber Bands Box',          @Stationery,  'BOX',  0, 15,   1.50),
('STAT-015', 'Paper Clips Box 100',       @Stationery,  'BOX',  0, 20,   1.00);

-- Insert into ItemMasters if SKU not already present
INSERT INTO ItemMasters (Id, SKU, ItemName, CategoryId, UnitOfMeasure, RequiresInspection, MinStockLevel, UnitPrice, Status, IsDeleted, CreatedAt)
SELECT NEWID(), t.SKU, t.ItemName, t.CategoryId, t.UnitOfMeasure, t.RequiresInspection, t.MinStockLevel, t.UnitPrice, 'Active', 0, GETUTCDATE()
FROM #TempItems t
WHERE NOT EXISTS (SELECT 1 FROM ItemMasters im WHERE im.SKU = t.SKU AND im.IsDeleted = 0);

DROP TABLE #TempItems;

-- 3. Ensure Main Warehouse exists
IF NOT EXISTS (SELECT 1 FROM Warehouses WHERE LocationCode = 'WH-MAIN')
    INSERT INTO Warehouses (Id, WarehouseName, LocationCode, City, IsActive, CreatedAt, IsDeleted)
    VALUES (NEWID(), 'Main Warehouse', 'WH-MAIN', 'Addis Ababa', 1, GETUTCDATE(), 0);

DECLARE @WarehouseId UNIQUEIDENTIFIER = (SELECT TOP 1 Id FROM Warehouses WHERE LocationCode = 'WH-MAIN');

-- 4. Ensure Shelf Locations exist (Zone A for Electronics, Zone B for Furniture, Zone C for Stationery)
IF NOT EXISTS (SELECT 1 FROM ShelfLocations WHERE WarehouseId = @WarehouseId AND Aisle = 'A' AND Rack = 'R1' AND ShelfNumber = 'S1')
    INSERT INTO ShelfLocations (Id, WarehouseId, Aisle, Rack, ShelfNumber, QRCodeValue, Zone, IsActive, Capacity, CreatedAt, IsDeleted)
    VALUES (NEWID(), @WarehouseId, 'A', 'R1', 'S1', 'A-R1-S1', 'Electronics Zone', 1, 500, GETUTCDATE(), 0);

IF NOT EXISTS (SELECT 1 FROM ShelfLocations WHERE WarehouseId = @WarehouseId AND Aisle = 'B' AND Rack = 'R1' AND ShelfNumber = 'S1')
    INSERT INTO ShelfLocations (Id, WarehouseId, Aisle, Rack, ShelfNumber, QRCodeValue, Zone, IsActive, Capacity, CreatedAt, IsDeleted)
    VALUES (NEWID(), @WarehouseId, 'B', 'R1', 'S1', 'B-R1-S1', 'Furniture Zone', 1, 200, GETUTCDATE(), 0);

IF NOT EXISTS (SELECT 1 FROM ShelfLocations WHERE WarehouseId = @WarehouseId AND Aisle = 'C' AND Rack = 'R1' AND ShelfNumber = 'S1')
    INSERT INTO ShelfLocations (Id, WarehouseId, Aisle, Rack, ShelfNumber, QRCodeValue, Zone, IsActive, Capacity, CreatedAt, IsDeleted)
    VALUES (NEWID(), @WarehouseId, 'C', 'R1', 'S1', 'C-R1-S1', 'Stationery Zone', 1, 1000, GETUTCDATE(), 0);

DECLARE @ShelfElec UNIQUEIDENTIFIER = (SELECT TOP 1 Id FROM ShelfLocations WHERE WarehouseId = @WarehouseId AND Aisle = 'A' AND Rack = 'R1' AND ShelfNumber = 'S1');
DECLARE @ShelfFurn UNIQUEIDENTIFIER = (SELECT TOP 1 Id FROM ShelfLocations WHERE WarehouseId = @WarehouseId AND Aisle = 'B' AND Rack = 'R1' AND ShelfNumber = 'S1');
DECLARE @ShelfStat UNIQUEIDENTIFIER = (SELECT TOP 1 Id FROM ShelfLocations WHERE WarehouseId = @WarehouseId AND Aisle = 'C' AND Rack = 'R1' AND ShelfNumber = 'S1');

-- 5. Seed InventoryStock for items that do not have stock yet
-- Electronics stock (25 items each)
INSERT INTO InventoryStocks (Id, ItemId, ShelfId, CurrentQuantity, ReservedQuantity, CreatedAt, IsDeleted)
SELECT NEWID(), im.Id, @ShelfElec, 25, 0, GETUTCDATE(), 0
FROM ItemMasters im
WHERE im.SKU LIKE 'ELEC%' 
  AND im.IsDeleted = 0 
  AND NOT EXISTS (SELECT 1 FROM InventoryStocks st WHERE st.ItemId = im.Id);

-- Furniture stock (15 items each)
INSERT INTO InventoryStocks (Id, ItemId, ShelfId, CurrentQuantity, ReservedQuantity, CreatedAt, IsDeleted)
SELECT NEWID(), im.Id, @ShelfFurn, 15, 0, GETUTCDATE(), 0
FROM ItemMasters im
WHERE im.SKU LIKE 'FURN%' 
  AND im.IsDeleted = 0 
  AND NOT EXISTS (SELECT 1 FROM InventoryStocks st WHERE st.ItemId = im.Id);

-- Stationery stock (50 items each)
INSERT INTO InventoryStocks (Id, ItemId, ShelfId, CurrentQuantity, ReservedQuantity, CreatedAt, IsDeleted)
SELECT NEWID(), im.Id, @ShelfStat, 50, 0, GETUTCDATE(), 0
FROM ItemMasters im
WHERE im.SKU LIKE 'STAT%' 
  AND im.IsDeleted = 0 
  AND NOT EXISTS (SELECT 1 FROM InventoryStocks st WHERE st.ItemId = im.Id);

-- Summary of seeded data
SELECT 
    (SELECT COUNT(*) FROM ItemMasters WHERE IsDeleted = 0) AS TotalActiveItems,
    (SELECT COUNT(*) FROM InventoryStocks WHERE IsDeleted = 0) AS TotalStockRecords,
    (SELECT SUM(CurrentQuantity) FROM InventoryStocks WHERE IsDeleted = 0) AS TotalUnitsInStock;
