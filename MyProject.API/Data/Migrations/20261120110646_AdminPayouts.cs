using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace MyProject.API.Data.Migrations
{
    /// <inheritdoc />
    public partial class AdminPayouts : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<DateTime>(
                name: "PayoutBankUpdatedAt",
                table: "Users",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "PayoutAccountName",
                table: "Transfers",
                type: "text",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "PayoutBankName",
                table: "Transfers",
                type: "text",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "PayoutIban",
                table: "Transfers",
                type: "text",
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "PayoutBankUpdatedAt",
                table: "Users");

            migrationBuilder.DropColumn(
                name: "PayoutAccountName",
                table: "Transfers");

            migrationBuilder.DropColumn(
                name: "PayoutBankName",
                table: "Transfers");

            migrationBuilder.DropColumn(
                name: "PayoutIban",
                table: "Transfers");
        }
    }
}
