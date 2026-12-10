using Microsoft.EntityFrameworkCore;
using MyProject.API.Data;
using MyProject.API.Services;

namespace MyProject.API.Endpoints;

public static class ChatSafetyEndpoints
{
    const int RecentViolations = 500;

    public static void MapChatSafety(this WebApplication app)
    {
        var g = app.MapGroup("/api/admin/chat-safety").RequireAuthorization(pol => pol.RequireRole("Admin"));

        // Users with blocked contact-sharing attempts, most recent first.
        g.MapGet("/", async (HttpContext http, int? page, int? pageSize, AppDb db) =>
        {
            var rows = await db.ChatViolations.Include(v => v.User).OrderByDescending(v => v.CreatedAt).Take(RecentViolations).ToListAsync();
            var now = DateTime.UtcNow;
            return rows.GroupBy(v => v.UserId).Select(u =>
            {
                var user = u.First().User!;
                return new
                {
                    user = new { user.Id, user.FullName, user.Phone, user.Role, user.AvatarUrl },
                    restricted = user.ChatRestricted,
                    mutedUntil = user.ChatMutedUntil > now ? user.ChatMutedUntil : null,
                    strikes = u.Count(v => !v.Cleared && v.CreatedAt >= now.AddDays(-30)),
                    total = u.Count(),
                    lastAt = u.First().CreatedAt,
                    items = u.Take(8).Select(v => new { v.Id, v.Kind, v.Split, v.Action, v.Sample, v.Cleared, v.CreatedAt }),
                };
            }).PageList(http, page, pageSize);
        });

        // Gives the user a clean slate: chat is back on and earlier attempts stop counting.
        g.MapPost("/{userId:guid}/lift", async (Guid userId, AppDb db, AuditService audit, Notifier notify) =>
        {
            var user = await db.Users.FirstOrDefaultAsync(u => u.Id == userId);
            if (user == null) return Results.NotFound();
            user.ChatRestricted = false;
            user.ChatMutedUntil = null;
            await db.ChatViolations.Where(v => v.UserId == userId && !v.Cleared).ExecuteUpdateAsync(s => s.SetProperty(v => v.Cleared, true));
            audit.Log("chat.lift", "User", userId, $"رفع تقييد المحادثة عن {user.FullName}");
            await db.SaveChangesAsync();
            await notify.Send(userId, "تمت إعادة تفعيل المحادثة", "تمت مراجعة حسابك ويمكنك إرسال الرسائل من جديد.", "info", "/messages");
            return Results.Ok();
        });
    }
}
