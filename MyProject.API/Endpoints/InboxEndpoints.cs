using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using MyProject.API.Data;
using MyProject.API.Services;

namespace MyProject.API.Endpoints;

/// <summary>
/// The chat inbox. Search, filters and "past conversations" run here so the list can be loaded page by page.
/// Each conversation carries the stay that matters most between the two people, so apps no longer load every booking.
/// </summary>
public static class InboxEndpoints
{
    public record ArchiveReq(bool Archived, DateTime? At);

    record Head(Guid Other, DateTime At, int Unread);

    static bool Hidden(Message m) => m.MaskedAt != null || ContactFilter.Check(m.Body) != null;

    static IQueryable<Message> Mine(AppDb db, Guid uid) => db.Messages.Where(m => m.SenderId == uid || m.ReceiverId == uid);

    static DateOnly RiyadhToday() => DateOnly.FromDateTime(DateTime.UtcNow.AddHours(3));

    /// <summary>Where a stay is today, the same rule the apps use for their labels.</summary>
    static string? Phase(Booking? b)
    {
        if (b == null) return null;
        if (b.Status == BookingStatus.Cancelled) return "cancelled";
        var today = RiyadhToday();
        if (b.CheckIn <= today && b.CheckOut > today) return "current";
        return b.CheckIn > today ? "upcoming" : "past";
    }

    /// <summary>Stays between this user and each of the others, most relevant first: the conversation's listing, then active, then newest.</summary>
    static async Task<Dictionary<Guid, List<Booking>>> Stays(AppDb db, Guid uid, ICollection<Guid> others, IReadOnlyDictionary<Guid, Guid?> listingOf)
    {
        var rows = await db.Bookings.AsNoTracking().Include(b => b.Property)
            .Where(b => (b.Property!.HostId == uid && others.Contains(b.GuestId)) || (b.GuestId == uid && others.Contains(b.Property!.HostId)))
            .ToListAsync();
        return rows.GroupBy(b => b.GuestId == uid ? b.Property!.HostId : b.GuestId).ToDictionary(g => g.Key, g =>
        {
            var pid = listingOf.GetValueOrDefault(g.Key);
            int Rank(Booking b) => (b.PropertyId == pid ? 2 : 0) + (b.Status != BookingStatus.Cancelled ? 1 : 0);
            return g.OrderByDescending(Rank).ThenByDescending(b => b.CheckIn).ToList();
        });
    }

    /// <summary>The listing each conversation is about: the latest message that names one.</summary>
    static async Task<Dictionary<Guid, Guid?>> ListingOf(AppDb db, Guid uid, ICollection<Guid> others)
    {
        var rows = await Mine(db, uid).Where(m => m.PropertyId != null && others.Contains(m.SenderId == uid ? m.ReceiverId : m.SenderId))
            .GroupBy(m => m.SenderId == uid ? m.ReceiverId : m.SenderId)
            .Select(g => new { Other = g.Key, Pid = g.OrderByDescending(m => m.CreatedAt).Select(m => m.PropertyId).First() })
            .ToListAsync();
        return rows.ToDictionary(x => x.Other, x => x.Pid);
    }

    /// <summary>The full conversations (messages included) for these people, in the order given.</summary>
    static async Task<List<object>> Build(AppDb db, Guid uid, IList<Guid> others, Dictionary<Guid, List<Booking>> stays, Dictionary<Guid, DateTime> archived, bool allStays = false)
    {
        var msgs = await Mine(db, uid).AsNoTracking().Where(m => others.Contains(m.SenderId == uid ? m.ReceiverId : m.SenderId))
            .Include(m => m.Sender).Include(m => m.Receiver).OrderByDescending(m => m.CreatedAt).ToListAsync();
        var propIds = msgs.Where(m => m.PropertyId != null).Select(m => m.PropertyId!.Value).Distinct().ToList();
        var props = await db.Properties.Where(x => propIds.Contains(x.Id))
            .Select(x => new { x.Id, x.Title, x.Code, image = x.Images.OrderBy(i => i.Order).Select(i => i.Url).FirstOrDefault() }).ToDictionaryAsync(x => x.Id);
        var shown = others.SelectMany(o => (stays.GetValueOrDefault(o) ?? []).Take(allStays ? 20 : 1)).Select(b => b.Id).ToList();
        var details = await db.Bookings.AsNoTracking().Where(b => shown.Contains(b.Id)).WithDetails().ToDictionaryAsync(b => b.Id);
        object? View(Booking b) => details.TryGetValue(b.Id, out var d) ? GuestEndpoints.BookingView(d) : null;
        var byOther = msgs.GroupBy(m => m.SenderId == uid ? m.ReceiverId : m.SenderId).ToDictionary(g => g.Key, g => g.ToList());
        var result = new List<object>();
        foreach (var o in others)
        {
            var list = stays.GetValueOrDefault(o) ?? [];
            if (!byOther.TryGetValue(o, out var g))
            {
                // Booked but no messages yet: an empty thread so the first message can be sent.
                if (!allStays || list.Count == 0 || !details.TryGetValue(list[0].Id, out var d)) continue;
                var who = d.GuestId == uid ? d.Property!.Host! : d.Guest!;
                result.Add(new
                {
                    user = new { who.Id, who.FullName, who.AvatarUrl, who.Role },
                    property = new { d.Property!.Id, d.Property.Title, d.Property.Code, image = d.Property.Images.OrderBy(i => i.Order).Select(i => i.Url).FirstOrDefault() },
                    last = "", lastMasked = false, lastMine = false, at = (DateTime?)null, unread = 0, archived = false,
                    stay = View(list[0]), stays = list.Take(20).Select(View),
                    messages = Array.Empty<object>(),
                });
                continue;
            }
            var first = g[0];
            var other = first.SenderId == uid ? first.Receiver! : first.Sender!;
            var pid = g.FirstOrDefault(m => m.PropertyId != null)?.PropertyId;
            result.Add(new
            {
                user = new { other.Id, other.FullName, other.AvatarUrl, other.Role },
                property = pid != null && props.TryGetValue(pid.Value, out var pr) ? pr : null,
                last = Hidden(first) ? "" : first.Body, lastMasked = Hidden(first), lastMine = first.SenderId == uid, at = first.CreatedAt,
                unread = g.Count(m => m.ReceiverId == uid && !m.IsRead),
                archived = archived.TryGetValue(o, out var a) && first.CreatedAt <= a,
                stay = list.Count > 0 ? View(list[0]) : null,
                stays = allStays ? list.Take(20).Select(View) : null,
                messages = g.OrderBy(m => m.CreatedAt).Select(m => new { m.Id, Body = Hidden(m) ? "" : m.Body, masked = Hidden(m), m.CreatedAt, mine = m.SenderId == uid, m.IsRead }),
            });
        }
        return result;
    }

    public static void MapInbox(this WebApplication app)
    {
        var g = app.MapGroup("/api/messages").RequireAuthorization();

        // archived: true = past conversations only, false = inbox only, missing = both (older app versions filter on the phone).
        // filter: upcoming | current | inquiry (no stay with this person). unread: only conversations with unread messages.
        g.MapGet("/", async (HttpContext http, string? q, string? filter, bool? unread, bool? archived, int? page, int? pageSize, ClaimsPrincipal p, AppDb db) =>
        {
            var uid = p.UserId();
            var heads = await Mine(db, uid).GroupBy(m => m.SenderId == uid ? m.ReceiverId : m.SenderId)
                .Select(x => new Head(x.Key, x.Max(m => m.CreatedAt), x.Count(m => m.ReceiverId == uid && !m.IsRead))).ToListAsync();
            var arch = await db.ConversationArchives.Where(a => a.UserId == uid).ToDictionaryAsync(a => a.OtherUserId, a => a.ArchivedAt);
            IEnumerable<Head> list = heads;
            if (archived is { } wantArchived) list = list.Where(h => (arch.TryGetValue(h.Other, out var a) && h.At <= a) == wantArchived);
            if (unread == true) list = list.Where(h => h.Unread > 0);
            var others = list.Select(h => h.Other).ToList();
            var listingOf = await ListingOf(db, uid, others);

            var term = q?.Trim();
            if (!string.IsNullOrEmpty(term))
            {
                var like = "%" + term.Replace("\\", "\\\\").Replace("%", "\\%").Replace("_", "\\_") + "%";
                var byName = await db.Users.Where(u => others.Contains(u.Id) && EF.Functions.ILike(u.FullName, like)).Select(u => u.Id).ToListAsync();
                var titles = await db.Properties.Where(x => EF.Functions.ILike(x.Title, like)).Select(x => x.Id).ToListAsync();
                var byText = (await Mine(db, uid).Where(m => m.MaskedAt == null && EF.Functions.ILike(m.Body, like))
                        .OrderByDescending(m => m.CreatedAt).Take(2000).Select(m => new { m.SenderId, m.ReceiverId, m.Body }).ToListAsync())
                    .Where(m => ContactFilter.Check(m.Body) == null).Select(m => m.SenderId == uid ? m.ReceiverId : m.SenderId);
                var hits = byName.Concat(byText).ToHashSet();
                others = others.Where(o => hits.Contains(o) || (listingOf.GetValueOrDefault(o) is { } pid && titles.Contains(pid))).ToList();
            }

            var stays = await Stays(db, uid, others, listingOf);
            if (filter is "upcoming" or "current" or "inquiry")
                others = others.Where(o =>
                {
                    var s = stays.GetValueOrDefault(o)?.FirstOrDefault();
                    return filter == "inquiry" ? s == null : Phase(s) == filter;
                }).ToList();

            var at = heads.ToDictionary(h => h.Other, h => h.At);
            var pageIds = others.OrderByDescending(o => at[o]).PageList(http, page, pageSize).ToList();
            return await Build(db, uid, pageIds, stays, arch);
        });

        // Unread messages across all conversations, for badges.
        g.MapGet("/unread", async (ClaimsPrincipal p, AppDb db) =>
        {
            var uid = p.UserId();
            return new { count = await db.Messages.CountAsync(m => m.ReceiverId == uid && !m.IsRead) };
        });

        // One conversation with all stays between the two people, for the chat screen.
        g.MapGet("/{userId:guid}", async (Guid userId, ClaimsPrincipal p, AppDb db) =>
        {
            var uid = p.UserId();
            var ids = new List<Guid> { userId };
            var stays = await Stays(db, uid, ids, await ListingOf(db, uid, ids));
            var arch = await db.ConversationArchives.Where(a => a.UserId == uid && a.OtherUserId == userId).ToDictionaryAsync(a => a.OtherUserId, a => a.ArchivedAt);
            var c = await Build(db, uid, ids, stays, arch, allStays: true);
            return c.Count > 0 ? Results.Ok(c[0]) : Results.NotFound();
        });

        // Move a conversation to "past conversations" or back. It returns by itself when a newer message arrives.
        g.MapPost("/{userId:guid}/archive", async (Guid userId, ArchiveReq r, ClaimsPrincipal p, AppDb db) =>
        {
            var uid = p.UserId();
            var row = await db.ConversationArchives.FindAsync(uid, userId);
            if (!r.Archived)
            {
                if (row != null) { db.ConversationArchives.Remove(row); await db.SaveChangesAsync(); }
                return Results.Ok();
            }
            var last = await Mine(db, uid).Where(m => m.SenderId == userId || m.ReceiverId == userId).MaxAsync(m => (DateTime?)m.CreatedAt);
            if (last == null) return Results.NotFound();
            // "At" lets apps move archives they kept on the phone: an older time keeps newer messages in the inbox.
            var when = r.At is { } t && t.ToUniversalTime() < last ? t.ToUniversalTime() : last.Value;
            if (row == null) db.ConversationArchives.Add(new ConversationArchive { UserId = uid, OtherUserId = userId, ArchivedAt = when });
            else row.ArchivedAt = when;
            await db.SaveChangesAsync();
            return Results.Ok();
        });
    }
}
