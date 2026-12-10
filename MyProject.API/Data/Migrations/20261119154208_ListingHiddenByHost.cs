using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace MyProject.API.Data.Migrations
{
    /// <inheritdoc />
    public partial class ListingHiddenByHost : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "HiddenByHost",
                table: "Properties",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            // Admin hides always carry a reason; a hidden listing without one was hidden by its owner.
            migrationBuilder.Sql(@"UPDATE ""Properties"" SET ""HiddenByHost"" = TRUE WHERE ""Status"" = 3 AND COALESCE(""ReviewReason"", '') = '';");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "HiddenByHost",
                table: "Properties");
        }
    }
}
