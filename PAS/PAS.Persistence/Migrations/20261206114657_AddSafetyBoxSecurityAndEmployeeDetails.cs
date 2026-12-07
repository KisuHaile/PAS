using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace PAS.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddSafetyBoxSecurityAndEmployeeDetails : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_InventoryStocks_ShelfLocations_ShelfLocationId",
                table: "InventoryStocks");

            migrationBuilder.DropIndex(
                name: "IX_InventoryStocks_ShelfLocationId",
                table: "InventoryStocks");

            migrationBuilder.DropColumn(
                name: "ShelfLocationId",
                table: "InventoryStocks");

            migrationBuilder.AddColumn<bool>(
                name: "Access247",
                table: "SafetyBoxes",
                type: "bit",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<string>(
                name: "AccessCode",
                table: "SafetyBoxes",
                type: "nvarchar(100)",
                maxLength: 100,
                nullable: true);

            migrationBuilder.AddColumn<bool>(
                name: "BiometricAccess",
                table: "SafetyBoxes",
                type: "bit",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<bool>(
                name: "CctvMonitored",
                table: "SafetyBoxes",
                type: "bit",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<string>(
                name: "Description",
                table: "SafetyBoxes",
                type: "nvarchar(500)",
                maxLength: 500,
                nullable: true);

            migrationBuilder.AddColumn<bool>(
                name: "KeyCardRequired",
                table: "SafetyBoxes",
                type: "bit",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<DateTime>(
                name: "HireDate",
                table: "Employees",
                type: "datetime2",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "Phone",
                table: "Employees",
                type: "nvarchar(30)",
                maxLength: 30,
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "Access247",
                table: "SafetyBoxes");

            migrationBuilder.DropColumn(
                name: "AccessCode",
                table: "SafetyBoxes");

            migrationBuilder.DropColumn(
                name: "BiometricAccess",
                table: "SafetyBoxes");

            migrationBuilder.DropColumn(
                name: "CctvMonitored",
                table: "SafetyBoxes");

            migrationBuilder.DropColumn(
                name: "Description",
                table: "SafetyBoxes");

            migrationBuilder.DropColumn(
                name: "KeyCardRequired",
                table: "SafetyBoxes");

            migrationBuilder.DropColumn(
                name: "HireDate",
                table: "Employees");

            migrationBuilder.DropColumn(
                name: "Phone",
                table: "Employees");

            migrationBuilder.AddColumn<Guid>(
                name: "ShelfLocationId",
                table: "InventoryStocks",
                type: "uniqueidentifier",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_InventoryStocks_ShelfLocationId",
                table: "InventoryStocks",
                column: "ShelfLocationId");

            migrationBuilder.AddForeignKey(
                name: "FK_InventoryStocks_ShelfLocations_ShelfLocationId",
                table: "InventoryStocks",
                column: "ShelfLocationId",
                principalTable: "ShelfLocations",
                principalColumn: "Id");
        }
    }
}
