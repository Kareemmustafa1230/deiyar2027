using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using MyProject.API.Data;
using MyProject.API.Services;

namespace MyProject.API.Endpoints;

public record NewTicketReq(string Subject, string Message, TicketCategory Category, Guid? BookingId, List<Guid>? FileIds);
public record TicketMessageReq(string Body, List<Guid>? FileIds, bool Internal = false, TicketStatus? Status = null);
public record TicketUpdateReq(TicketStatus? Status, TicketPriority? Priority, TicketCategory? Category, Guid? AssignedToId, bool Unassign = false);

public static class SupportEndpoints
{
    static async Task<object> Thread(AppDb db, PrivateFiles files, int ticketId, bool staff)
    {
        var msgs = await db.TicketMessages.Where(m => m.TicketId == ticketId && (staff || !m.IsInternal)).OrderBy(m => m.CreatedAt)
            .Select(m => new { m.Id, m.Body, m.IsStaff, m.IsInternal, m.CreatedAt, m.FileIds, sender = new { m.Sender!.Id, m.Sender.FullName, m.Sender.Role } })
            .ToListAsync();
        var list = new List<object>();
        foreach (var m in msgs) list.Add(new { m.Id, m.Body, m.IsStaff, m.IsInternal, m.CreatedAt, m.sender, files = await files.Views(m.FileIds) });
        return list;
    }

    public static void MapSupport(this WebApplication app)
    {
        // ---------- Guests, hosts and providers ----------
        var me = app.MapGroup("/api/tickets").RequireAuthorization();

        me.MapGet("/", async (int? page, int? pageSize, HttpContext http, ClaimsPrincipal p, AppDb db) =>
            await (await db.Tickets.Where(t => t.UserId == p.UserId()).OrderByDescending(t => t.UpdatedAt).Page(http, page, pageSize)).Select(t => new
            {
                t.Id, t.Subject, t.Category, t.Priority, t.Status, t.CreatedAt, t.UpdatedAt, t.BookingId,
                messages = t.Messages.Count(m => !m.IsInternal),
                lastFromStaff = t.Messages.Where(m => !m.IsInternal).OrderByDescending(m => m.CreatedAt).Select(m => m.IsStaff).FirstOrDefault(),
            }).ToListAsync());

        me.MapGet("/{id:int}", async (int id, ClaimsPrincipal p, AppDb db, PrivateFiles files) =>
        {
            var t = await db.Tickets.FirstOrDefaultAsync(x => x.Id == id && x.UserId == p.UserId());
            if (t == null) return Results.NotFound();
            return Results.Ok(new { t.Id, t.Subject, t.Category, t.Priority, t.Status, t.CreatedAt, t.UpdatedAt, t.BookingId, messages = await Thread(db, files, id, false) });
        });

        me.MapPost("/", async (NewTicketReq r, ClaimsPrincipal p, AppDb db, PrivateFiles files, Notifier notify) =>
        {
            if (string.IsNullOrWhiteSpace(r.Subject) || string.IsNullOrWhiteSpace(r.Message)) return Results.BadRequest(new { error = "subject_and_message_required" });
            var uid = p.UserId();
            if (!await files.OwnsAll(r.FileIds ?? [], uid)) return Results.BadRequest(new { error = "invalid_files" });
            if (r.BookingId is { } bid && !await db.Bookings.AnyAsync(b => b.Id == bid && (b.GuestId == uid || b.Property!.HostId == uid)))
                return Results.BadRequest(new { error = "invalid_booking" });
            var t = new SupportTicket { UserId = uid, Subject = r.Subject.Trim(), Message = r.Message.Trim(), Category = r.Category, BookingId = r.BookingId };
            t.Messages.Add(new TicketMessage { SenderId = uid, Body = r.Message.Trim(), FileIds = r.FileIds ?? [] });
            db.Tickets.Add(t);
            await db.SaveChangesAsync();
            foreach (var admin in await db.Users.Where(u => u.Role == UserRole.Admin && u.IsActive).Select(u => u.Id).ToListAsync())
                await notify.Send(admin, "طلب دعم جديد", $"#{t.Id} {t.Subject}", "support", $"/admin/tickets?id={t.Id}");
            return Results.Ok(new { t.Id });
        });

        me.MapPost("/{id:int}/messages", async (int id, TicketMessageReq r, ClaimsPrincipal p, AppDb db, PrivateFiles files, Notifier notify) =>
        {
            var uid = p.UserId();
            var t = await db.Tickets.FirstOrDefaultAsync(x => x.Id == id && x.UserId == uid);
            if (t == null) return Results.NotFound();
            if (t.Status == TicketStatus.Closed) return Results.BadRequest(new { error = "ticket_closed" });
            if (string.IsNullOrWhiteSpace(r.Body)) return Results.BadRequest(new { error = "message_required" });
            if (!await files.OwnsAll(r.FileIds ?? [], uid)) return Results.BadRequest(new { error = "invalid_files" });
            db.TicketMessages.Add(new TicketMessage { TicketId = id, SenderId = uid, Body = r.Body.Trim(), FileIds = r.FileIds ?? [] });
            t.Status = TicketStatus.Open; // the requester answered: back in the team's queue
            t.UpdatedAt = DateTime.UtcNow;
            await db.SaveChangesAsync();
            if (t.AssignedToId is { } a) await notify.Send(a, "رد جديد على طلب دعم", $"#{t.Id} {t.Subject}", "support", $"/admin/tickets?id={t.Id}");
            return Results.Ok();
        });

        // ---------- Admin ----------
        var g = app.MapGroup("/api/admin/tickets").RequireAuthorization(pol => pol.RequireRole("Admin"));

        g.MapGet("/", async (TicketStatus? status, TicketCategory? category, TicketPriority? priority, UserRole? role, string? q, bool? mine, int? page, int? pageSize, ClaimsPrincipal p, AppDb db) =>
        {
            var t = db.Tickets.AsQueryable();
            if (status is { } s) t = t.Where(x => x.Status == s);
            if (category is { } c) t = t.Where(x => x.Category == c);
            if (priority is { } pr) t = t.Where(x => x.Priority == pr);
            if (role is { } r) t = t.Where(x => x.User!.Role == r);
            if (mine == true) { var uid = p.UserId(); t = t.Where(x => x.AssignedToId == uid); }
            if (!string.IsNullOrWhiteSpace(q))
                t = t.Where(x => EF.Functions.ILike(x.Subject, $"%{q}%") || EF.Functions.ILike(x.User!.FullName, $"%{q}%") || x.User.Phone.Contains(q) || x.Id.ToString() == q);
            var counts = await db.Tickets.GroupBy(x => x.Status).Select(x => new { status = x.Key, count = x.Count() }).ToListAsync();
            var result = await t.OrderBy(x => x.Status == TicketStatus.Closed || x.Status == TicketStatus.Resolved).ThenByDescending(x => x.Priority).ThenByDescending(x => x.UpdatedAt)
                .Select(x => new
                {
                    x.Id, x.Subject, x.Category, x.Priority, x.Status, x.CreatedAt, x.UpdatedAt,
                    user = new { x.User!.Id, x.User.FullName, x.User.Phone, x.User.Role },
                    assignedTo = x.AssignedTo == null ? null : new { x.AssignedTo.Id, x.AssignedTo.FullName },
                    messages = x.Messages.Count,
                    waitingOnStaff = x.Messages.OrderByDescending(m => m.CreatedAt).Where(m => !m.IsInternal).Select(m => !m.IsStaff).FirstOrDefault(),
                }).Page(page, pageSize);
            return new { result, counts };
        });

        g.MapGet("/{id:int}", async (int id, AppDb db, PrivateFiles files) =>
        {
            var t = await db.Tickets.Include(x => x.User).Include(x => x.AssignedTo).FirstOrDefaultAsync(x => x.Id == id);
            if (t == null) return Results.NotFound();
            var booking = t.BookingId == null ? null : await db.Bookings.Where(b => b.Id == t.BookingId)
                .Select(b => new { b.Id, b.Code, b.Status, b.CheckIn, b.CheckOut, b.Total, property = b.Property!.Title }).FirstOrDefaultAsync();
            var history = await db.AuditLogs.Where(a => a.EntityType == "ticket" && a.EntityId == id.ToString()).OrderByDescending(a => a.CreatedAt)
                .Select(a => new { a.Action, a.ActorName, a.Summary, a.CreatedAt }).ToListAsync();
            return Results.Ok(new
            {
                t.Id, t.Subject, t.Category, t.Priority, t.Status, t.CreatedAt, t.UpdatedAt, booking, history,
                user = new { t.User!.Id, t.User.FullName, t.User.Phone, t.User.Email, t.User.Role },
                assignedTo = t.AssignedTo == null ? null : new { t.AssignedTo.Id, t.AssignedTo.FullName },
                messages = await Thread(db, files, id, true),
            });
        });

        g.MapPost("/{id:int}/messages", async (int id, TicketMessageReq r, ClaimsPrincipal p, AppDb db, PrivateFiles files, Notifier notify, AuditService audit) =>
        {
            var t = await db.Tickets.FindAsync(id);
            if (t == null) return Results.NotFound();
            if (string.IsNullOrWhiteSpace(r.Body)) return Results.BadRequest(new { error = "message_required" });
            var uid = p.UserId();
            if (!await files.OwnsAll(r.FileIds ?? [], uid)) return Results.BadRequest(new { error = "invalid_files" });
            db.TicketMessages.Add(new TicketMessage { TicketId = id, SenderId = uid, IsStaff = true, IsInternal = r.Internal, Body = r.Body.Trim(), FileIds = r.FileIds ?? [] });
            if (!r.Internal)
            {
                t.Reply = r.Body.Trim();
                t.Status = r.Status ?? TicketStatus.Answered;
                t.AssignedToId ??= uid;
            }
            t.UpdatedAt = DateTime.UtcNow;
            audit.Log(r.Internal ? "ticket.note" : "ticket.reply", "ticket", id, r.Internal ? "ملاحظة داخلية" : $"رد · الحالة: {t.Status}");
            await db.SaveChangesAsync();
            if (!r.Internal) await notify.Send(t.UserId, "وصلك رد من الدعم", t.Subject, "support", "/support");
            return Results.Ok();
        });

        g.MapPut("/{id:int}", async (int id, TicketUpdateReq r, AppDb db, Notifier notify, AuditService audit) =>
        {
            var t = await db.Tickets.FindAsync(id);
            if (t == null) return Results.NotFound();
            var changes = new List<string>();
            if (r.Status is { } s && s != t.Status) { changes.Add($"الحالة: {t.Status} → {s}"); t.Status = s; }
            if (r.Priority is { } pr && pr != t.Priority) { changes.Add($"الأولوية: {t.Priority} → {pr}"); t.Priority = pr; }
            if (r.Category is { } c && c != t.Category) { changes.Add($"التصنيف: {t.Category} → {c}"); t.Category = c; }
            if (r.Unassign) { t.AssignedToId = null; changes.Add("إلغاء التعيين"); }
            else if (r.AssignedToId is { } a && a != t.AssignedToId)
            {
                if (!await db.Users.AnyAsync(u => u.Id == a && u.Role == UserRole.Admin)) return Results.BadRequest(new { error = "invalid_assignee" });
                t.AssignedToId = a; changes.Add("تعيين مسؤول");
            }
            if (changes.Count == 0) return Results.Ok();
            t.UpdatedAt = DateTime.UtcNow;
            audit.Log("ticket.update", "ticket", id, string.Join(" · ", changes));
            await db.SaveChangesAsync();
            if (r.Status is TicketStatus.Resolved or TicketStatus.Closed)
                await notify.Send(t.UserId, r.Status == TicketStatus.Resolved ? "تم حل طلبك" : "تم إغلاق طلب الدعم", t.Subject, "support", "/support");
            return Results.Ok();
        });

        g.MapGet("/staff", async (AppDb db) => await db.Users.Where(u => u.Role == UserRole.Admin && u.IsActive).Select(u => new { u.Id, u.FullName }).ToListAsync());
    }
}
