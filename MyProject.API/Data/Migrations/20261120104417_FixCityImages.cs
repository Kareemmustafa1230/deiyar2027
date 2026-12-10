using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace MyProject.API.Data.Migrations
{
    /// <inheritdoc />
    public partial class FixCityImages : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "ImageCredit",
                table: "Cities",
                type: "text",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "ImageCreditUrl",
                table: "Cities",
                type: "text",
                nullable: true);

            // The original Khobar and AlUla photos were removed from Unsplash. Only rows still pointing at them are changed.
            migrationBuilder.Sql($"""
                UPDATE "Cities" SET "ImageUrl" = '{Seed.KhobarImage}', "ImageCredit" = '{Seed.KhobarImageCredit}', "ImageCreditUrl" = '{Seed.KhobarImageCreditUrl}'
                WHERE "ImageUrl" LIKE '%photo-1597212720158-e21dad559189%';
                UPDATE "Cities" SET "ImageUrl" = '{Seed.AlUlaImage}' WHERE "ImageUrl" LIKE '%photo-1586183189334-1c2dd6b7c5ea%';
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "ImageCredit",
                table: "Cities");

            migrationBuilder.DropColumn(
                name: "ImageCreditUrl",
                table: "Cities");
        }
    }
}
