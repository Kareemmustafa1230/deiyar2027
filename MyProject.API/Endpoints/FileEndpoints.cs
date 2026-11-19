using System.Security.Claims;
using Microsoft.AspNetCore.Mvc;
using MyProject.API.Data;
using MyProject.API.Services;

namespace MyProject.API.Endpoints;

public static class FileEndpoints
{
    public static void MapFiles(this WebApplication app)
    {
        // Private upload (ID documents, permits, claim evidence). Returns ids plus links only the uploader can use.
        app.MapPost("/api/files", async (HttpRequest req, ClaimsPrincipal p, AppDb db, PrivateFiles files) =>
        {
            var form = await req.ReadFormAsync();
            var purpose = form["purpose"].ToString() is { Length: > 0 and <= 40 } s ? s : "other";
            var saved = new List<StoredFile>();
            var errors = new List<object>();
            foreach (var f in form.Files.Take(20))
            {
                var (file, error) = await files.Save(f, p.UserId(), purpose);
                if (file != null) saved.Add(file); else errors.Add(new { name = f.FileName, error });
            }
            await db.SaveChangesAsync();
            if (saved.Count == 0) return Results.BadRequest(new { error = errors.Count > 0 ? "upload_rejected" : "no_files", errors });
            return Results.Ok(new { files = saved.Select(f => new { f.Id, f.FileName, f.ContentType, f.Size, url = files.Link(f.Id) }), errors });
        }).RequireAuthorization().DisableAntiforgery().WithMetadata(new RequestSizeLimitAttribute(220 * 1024 * 1024));

        // Signed link: works in <img>/<video> tags without a bearer token, expires after 30 minutes.
        app.MapGet("/api/files/{id:guid}", async (Guid id, long exp, string sig, AppDb db, PrivateFiles files, HttpContext ctx) =>
        {
            if (!files.Verify(id, exp, sig)) return Results.StatusCode(403);
            var f = await db.Files.FindAsync(id);
            if (f == null || !File.Exists(files.PathOf(f))) return Results.NotFound();
            ctx.Response.Headers["X-Content-Type-Options"] = "nosniff";
            ctx.Response.Headers["Cache-Control"] = "private, max-age=600";
            return Results.File(files.PathOf(f), f.ContentType, enableRangeProcessing: true);
        });
    }
}
