using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace PAS.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class FixInventoryStockRelationships : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_InventoryStocks_ItemMasters_ItemMasterId",
                table: "InventoryStocks");

            migrationBuilder.DropForeignKey(
                name: "FK_InventoryStocks_ShelfLocations_ShelfLocationId",
                table: "InventoryStocks");

            migrationBuilder.DropIndex(
                name: "IX_InventoryStocks_ItemMasterId",
                table: "InventoryStocks");

            migrationBuilder.DropIndex(
                name: "IX_InventoryStocks_ShelfLocationId",
                table: "InventoryStocks");

            migrationBuilder.DropColumn(
                name: "ItemMasterId",
                table: "InventoryStocks");

            migrationBuilder.DropColumn(
                name: "ShelfLocationId",
                table: "InventoryStocks");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<Guid>(
                name: "ItemMasterId",
                table: "InventoryStocks",
                type: "uniqueidentifier",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "ShelfLocationId",
                table: "InventoryStocks",
                type: "uniqueidentifier",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_InventoryStocks_ItemMasterId",
                table: "InventoryStocks",
                column: "ItemMasterId");

            migrationBuilder.CreateIndex(
                name: "IX_InventoryStocks_ShelfLocationId",
                table: "InventoryStocks",
                column: "ShelfLocationId");

            migrationBuilder.AddForeignKey(
                name: "FK_InventoryStocks_ItemMasters_ItemMasterId",
                table: "InventoryStocks",
                column: "ItemMasterId",
                principalTable: "ItemMasters",
                principalColumn: "Id");

            migrationBuilder.AddForeignKey(
                name: "FK_InventoryStocks_ShelfLocations_ShelfLocationId",
                table: "InventoryStocks",
                column: "ShelfLocationId",
                principalTable: "ShelfLocations",
                principalColumn: "Id");
        }
    }
}
