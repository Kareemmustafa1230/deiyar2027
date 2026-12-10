using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace MyProject.API.Data.Migrations
{
    /// <inheritdoc />
    public partial class HostPayoutSettings : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "PayoutSchedule",
                table: "Users",
                type: "integer",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<decimal>(
                name: "PayoutThreshold",
                table: "Users",
                type: "numeric",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "PayoutTransferId",
                table: "Bookings",
                type: "uuid",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_Bookings_PayoutTransferId",
                table: "Bookings",
                column: "PayoutTransferId");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_Bookings_PayoutTransferId",
                table: "Bookings");

            migrationBuilder.DropColumn(
                name: "PayoutSchedule",
                table: "Users");

            migrationBuilder.DropColumn(
                name: "PayoutThreshold",
                table: "Users");

            migrationBuilder.DropColumn(
                name: "PayoutTransferId",
                table: "Bookings");
        }
    }
}
