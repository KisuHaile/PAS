using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace PAS.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddComplianceDocumentMetadata : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "Category",
                table: "DocumentAttachments",
                type: "nvarchar(100)",
                maxLength: 100,
                nullable: false,
                defaultValue: "Other");

            migrationBuilder.AddColumn<string>(
                name: "Classification",
                table: "DocumentAttachments",
                type: "nvarchar(50)",
                maxLength: 50,
                nullable: false,
                defaultValue: "Internal");

            migrationBuilder.AddColumn<string>(
                name: "Description",
                table: "DocumentAttachments",
                type: "nvarchar(1000)",
                maxLength: 1000,
                nullable: true);

            migrationBuilder.AddColumn<DateTime>(
                name: "ExpiryDate",
                table: "DocumentAttachments",
                type: "datetime2",
                nullable: true);

            migrationBuilder.AddColumn<long>(
                name: "FileSize",
                table: "DocumentAttachments",
                type: "bigint",
                nullable: false,
                defaultValue: 0L);

            migrationBuilder.AddColumn<string>(
                name: "RelatedEntityReference",
                table: "DocumentAttachments",
                type: "nvarchar(100)",
                maxLength: 100,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "Sha256Hash",
                table: "DocumentAttachments",
                type: "nvarchar(64)",
                maxLength: 64,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "Status",
                table: "DocumentAttachments",
                type: "nvarchar(50)",
                maxLength: 50,
                nullable: false,
                defaultValue: "Pending Review");

            migrationBuilder.AddColumn<string>(
                name: "StatusRemarks",
                table: "DocumentAttachments",
                type: "nvarchar(500)",
                maxLength: 500,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "Title",
                table: "DocumentAttachments",
                type: "nvarchar(255)",
                maxLength: 255,
                nullable: false,
                defaultValue: "");

            migrationBuilder.AddColumn<Guid>(
                name: "UploadedById",
                table: "DocumentAttachments",
                type: "uniqueidentifier",
                nullable: false,
                defaultValue: new Guid("00000000-0000-0000-0000-000000000000"));

            migrationBuilder.AddColumn<DateTime>(
                name: "VerifiedAt",
                table: "DocumentAttachments",
                type: "datetime2",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "VerifiedById",
                table: "DocumentAttachments",
                type: "uniqueidentifier",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_DocumentAttachments_Category",
                table: "DocumentAttachments",
                column: "Category");

            migrationBuilder.CreateIndex(
                name: "IX_DocumentAttachments_ExpiryDate",
                table: "DocumentAttachments",
                column: "ExpiryDate");

            migrationBuilder.CreateIndex(
                name: "IX_DocumentAttachments_Status",
                table: "DocumentAttachments",
                column: "Status");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_DocumentAttachments_Category",
                table: "DocumentAttachments");

            migrationBuilder.DropIndex(
                name: "IX_DocumentAttachments_ExpiryDate",
                table: "DocumentAttachments");

            migrationBuilder.DropIndex(
                name: "IX_DocumentAttachments_Status",
                table: "DocumentAttachments");

            migrationBuilder.DropColumn(
                name: "Category",
                table: "DocumentAttachments");

            migrationBuilder.DropColumn(
                name: "Classification",
                table: "DocumentAttachments");

            migrationBuilder.DropColumn(
                name: "Description",
                table: "DocumentAttachments");

            migrationBuilder.DropColumn(
                name: "ExpiryDate",
                table: "DocumentAttachments");

            migrationBuilder.DropColumn(
                name: "FileSize",
                table: "DocumentAttachments");

            migrationBuilder.DropColumn(
                name: "RelatedEntityReference",
                table: "DocumentAttachments");

            migrationBuilder.DropColumn(
                name: "Sha256Hash",
                table: "DocumentAttachments");

            migrationBuilder.DropColumn(
                name: "Status",
                table: "DocumentAttachments");

            migrationBuilder.DropColumn(
                name: "StatusRemarks",
                table: "DocumentAttachments");

            migrationBuilder.DropColumn(
                name: "Title",
                table: "DocumentAttachments");

            migrationBuilder.DropColumn(
                name: "UploadedById",
                table: "DocumentAttachments");

            migrationBuilder.DropColumn(
                name: "VerifiedAt",
                table: "DocumentAttachments");

            migrationBuilder.DropColumn(
                name: "VerifiedById",
                table: "DocumentAttachments");
        }
    }
}
