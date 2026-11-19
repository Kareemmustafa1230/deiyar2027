using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using MyProject.API.Data;
using MyProject.API.Hubs;

namespace MyProject.API.Services;

/// <summary>What the sender is told after a blocked message.</summary>
public record ChatVerdict(string Kind, bool Split, string Action, int Strikes, DateTime? Until);

/// <summary>Whether a user may currently send chat messages.</summary>
public record ChatStatus(bool Blocked, bool Restricted, DateTime? Until, int Strikes);

/// <summary>
/// Blocks contact details before delivery, hides pieces of a split number that were already delivered, and applies the penalty ladder:
/// warning, final warning, 24 hours without chat, 7 days without chat, then no chat until an admin reviews the account.
/// </summary>
public class ChatGuard(AppDb db, Notifier notify, IHubContext<NotificationHub> hub)
{
    const int RecentMessages = 15;
    static readonly TimeSpan FragmentWindow = TimeSpan.FromHours(24);
    static readonly TimeSpan StrikeWindow = TimeSpan.FromDays(30);

    Task<int> CountStrikes(Guid userId)
    {
        var since = DateTime.UtcNow - StrikeWindow;
        return db.ChatViolations.CountAsync(v => v.UserId == userId && !v.Cleared && v.CreatedAt >= since);
    }

    public async Task<ChatStatus> Status(Guid userId)
    {
        var u = await db.Users.Where(x => x.Id == userId).Select(x => new { x.ChatRestricted, x.ChatMutedUntil }).FirstAsync();
        var until = u.ChatMutedUntil > DateTime.UtcNow ? u.ChatMutedUntil : null;
        return new ChatStatus(u.ChatRestricted || until != null, u.ChatRestricted, until, await CountStrikes(userId));
    }

    /// <summary>Returns null when the message may be delivered. Otherwise records the violation and applies its penalty.</summary>
    public async Task<ChatVerdict?> Inspect(Guid senderId, Guid receiverId, string body)
    {
        var now = DateTime.UtcNow;
        var kind = ContactFilter.Check(body);
        List<Message> pieces = [];
        if (kind == null)
        {
            pieces = await SplitPieces(senderId, receiverId, body, now);
            if (pieces.Count == 0) return null;
            kind = "phone";
        }

        var split = pieces.Count > 0;
        foreach (var piece in pieces) piece.MaskedAt = now;
        var user = await db.Users.FirstAsync(u => u.Id == senderId);
        var strikes = await CountStrikes(senderId) + 1;
        var action = ApplyPenalty(user, strikes, now);
        db.ChatViolations.Add(new ChatViolation
        {
            UserId = senderId, ReceiverId = receiverId, Kind = kind, Split = split, Action = action,
            Sample = kind == "phone" ? ContactFilter.MaskedSample(body) : null,
        });
        await db.SaveChangesAsync();

        if (split) await hub.Clients.Group(receiverId.ToString()).SendAsync("chat-masked", new { ids = pieces.Select(p => p.Id) });
        if (action == "muted") await notify.Send(senderId, "تم إيقاف المحادثة مؤقتًا", "تكررت محاولات إرسال بيانات تواصل في المحادثة، فتم إيقاف الإرسال مؤقتًا.", "warning", "/support");
        if (action == "restricted") await notify.Send(senderId, "تم تقييد المحادثة", "تكررت محاولات إرسال بيانات تواصل، والمحادثة موقوفة لحين مراجعة الإدارة.", "warning", "/support");
        return new ChatVerdict(kind, split, action, strikes, user.ChatMutedUntil);
    }

    async Task<List<Message>> SplitPieces(Guid senderId, Guid receiverId, string body, DateTime now)
    {
        var newest = ContactFilter.FragmentOf(0, body, now);
        if (newest == null) return [];
        var since = now - FragmentWindow;
        var recent = await db.Messages
            .Where(m => m.SenderId == senderId && m.ReceiverId == receiverId && m.MaskedAt == null && m.CreatedAt >= since)
            .OrderByDescending(m => m.CreatedAt).Take(RecentMessages).ToListAsync();
        recent.Reverse();
        var fragments = recent.Select(m => ContactFilter.FragmentOf(m.Id, m.Body, m.CreatedAt)).OfType<ContactFilter.Fragment>().Append(newest).ToList();
        var ids = ContactFilter.FindSplitNumber(fragments);
        return ids == null ? [] : recent.Where(m => ids.Contains(m.Id)).ToList();
    }

    static string ApplyPenalty(User user, int strikes, DateTime now)
    {
        switch (strikes)
        {
            case 1: return "warning";
            case 2: return "final_warning";
            case 3: user.ChatMutedUntil = now.AddHours(24); return "muted";
            case 4: user.ChatMutedUntil = now.AddDays(7); return "muted";
            default: user.ChatRestricted = true; user.ChatMutedUntil = null; return "restricted";
        }
    }
}
