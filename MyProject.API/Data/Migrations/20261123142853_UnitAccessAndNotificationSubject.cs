using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace MyProject.API.Data.Migrations
{
    /// <inheritdoc />
    public partial class UnitAccessAndNotificationSubject : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "AccessBuildingPhoto",
                table: "Properties",
                type: "text",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "AccessDoorPhoto",
                table: "Properties",
                type: "text",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "AccessEntrancePhoto",
                table: "Properties",
                type: "text",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "AccessFloor",
                table: "Properties",
                type: "integer",
                nullable: true);

            migrationBuilder.AddColumn<bool>(
                name: "AccessHasInnerDoor",
                table: "Properties",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<string>(
                name: "AccessInnerDoorPhoto",
                table: "Properties",
                type: "text",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "AccessUnitNumber",
                table: "Properties",
                type: "text",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "Subject",
                table: "Notifications",
                type: "text",
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "AccessBuildingPhoto",
                table: "Properties");

            migrationBuilder.DropColumn(
                name: "AccessDoorPhoto",
                table: "Properties");

            migrationBuilder.DropColumn(
                name: "AccessEntrancePhoto",
                table: "Properties");

            migrationBuilder.DropColumn(
                name: "AccessFloor",
                table: "Properties");

            migrationBuilder.DropColumn(
                name: "AccessHasInnerDoor",
                table: "Properties");

            migrationBuilder.DropColumn(
                name: "AccessInnerDoorPhoto",
                table: "Properties");

            migrationBuilder.DropColumn(
                name: "AccessUnitNumber",
                table: "Properties");

            migrationBuilder.DropColumn(
                name: "Subject",
                table: "Notifications");
        }
    }
}
