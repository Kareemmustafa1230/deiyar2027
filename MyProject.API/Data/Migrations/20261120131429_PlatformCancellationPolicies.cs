using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace MyProject.API.Data.Migrations
{
    /// <inheritdoc />
    public partial class PlatformCancellationPolicies : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "DeadlineHour",
                table: "CancellationPolicies",
                type: "integer",
                nullable: true);

            migrationBuilder.AddColumn<bool>(
                name: "GuestCanCancel",
                table: "CancellationPolicies",
                type: "boolean",
                nullable: false,
                defaultValue: true);

            migrationBuilder.AddColumn<int>(
                name: "Recommendation",
                table: "CancellationPolicies",
                type: "integer",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<int>(
                name: "SortOrder",
                table: "CancellationPolicies",
                type: "integer",
                nullable: false,
                defaultValue: 0);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "DeadlineHour",
                table: "CancellationPolicies");

            migrationBuilder.DropColumn(
                name: "GuestCanCancel",
                table: "CancellationPolicies");

            migrationBuilder.DropColumn(
                name: "Recommendation",
                table: "CancellationPolicies");

            migrationBuilder.DropColumn(
                name: "SortOrder",
                table: "CancellationPolicies");
        }
    }
}
