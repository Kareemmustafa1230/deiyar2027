using System;
using System.Collections.Generic;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace MyProject.API.Data.Migrations
{
    /// <inheritdoc />
    public partial class QuickReplyTemplates : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "OffsetDays",
                table: "MessageTemplates",
                type: "integer",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<List<Guid>>(
                name: "PropertyIds",
                table: "MessageTemplates",
                type: "uuid[]",
                nullable: false,
                defaultValueSql: "'{}'::uuid[]");

            migrationBuilder.AddColumn<string>(
                name: "SendTime",
                table: "MessageTemplates",
                type: "text",
                nullable: true);

            migrationBuilder.AddColumn<DateTime>(
                name: "UpdatedAt",
                table: "MessageTemplates",
                type: "timestamp with time zone",
                nullable: false,
                defaultValue: new DateTime(1, 1, 1, 0, 0, 0, 0, DateTimeKind.Unspecified));

            // Existing automatic messages keep their single listing and get a sensible "last edited" date.
            migrationBuilder.Sql(@"UPDATE ""MessageTemplates"" SET ""PropertyIds"" = ARRAY[""PropertyId""] WHERE ""PropertyId"" IS NOT NULL;");
            migrationBuilder.Sql(@"UPDATE ""MessageTemplates"" SET ""UpdatedAt"" = ""CreatedAt"";");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "OffsetDays",
                table: "MessageTemplates");

            migrationBuilder.DropColumn(
                name: "PropertyIds",
                table: "MessageTemplates");

            migrationBuilder.DropColumn(
                name: "SendTime",
                table: "MessageTemplates");

            migrationBuilder.DropColumn(
                name: "UpdatedAt",
                table: "MessageTemplates");
        }
    }
}
