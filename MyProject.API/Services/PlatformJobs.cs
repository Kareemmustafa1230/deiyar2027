using System.Globalization;
using System.Security.Claims;
using System.Text;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using MyProject.API.Data;

namespace MyProject.API.Services;

/// <summary>Staff accounts with a permission list only reach the admin sections on it. Super admins (no list) reach everything.</summary>
public class StaffPermissionMiddleware(RequestDelegate next)
{
    public static readonly string[] Sections =
    [
        "users", "verifications", "properties", "bookings", "finance", "payments", "claims", "chatSafety", "reviews", "policies", "audit",
        "services", "offers", "notifications", "tickets", "catalog", "settings", "coupons", "analytics", "content", "staff",
    ];

    static readonly Dictionary<string, string> BySegment = new()
    {
        ["users"] = "users", ["verifications"] = "verifications", ["properties"] = "properties", ["bookings"] = "bookings",
        ["finance"] = "finance", ["payments"] = "payments", ["claims"] = "claims", ["chat-safety"] = "chatSafety", ["reviews"] = "reviews",
        ["policies"] = "policies", ["audit"] = "audit", ["services"] = "services", ["service-bookings"] = "services", ["offers"] = "offers",
        ["notifications"] = "notifications", ["tickets"] = "tickets", ["cities"] = "catalog", ["districts"] = "catalog", ["lookups"] = "catalog",
        ["types"] = "catalog", ["settings"] = "settings", ["coupons"] = "coupons", ["analytics"] = "analytics", ["duplicates"] = "analytics",
        ["content"] = "content", ["faq"] = "content", ["staff"] = "staff",
    };

    public async Task Invoke(HttpContext ctx)
    {
        var path = ctx.Request.Path.Value ?? "";
        if (path.StartsWith("/api/admin/", StringComparison.OrdinalIgnoreCase) && ctx.User.FindFirstValue("perms") is { } perms)
        {
            var segment = path["/api/admin/".Length..].Split('/')[0].ToLowerInvariant();
            // A staff member's own permission edit (users/{id}/permissions) needs "staff", not "users".
            var section = path.EndsWith("/permissions", StringComparison.OrdinalIgnoreCase) ? "staff" : BySegment.GetValueOrDefault(segment);
            if (section != null && !perms.Split(',').Contains(section))
            {
                ctx.Response.StatusCode = 403;
                await ctx.Response.WriteAsJsonAsync(new { error = "no_permission", section });
                return;
            }
        }
        await next(ctx);
    }
}

/// <summary>Co-hosts act as the owner but cannot change the owner's profile, team, identity or payout details.</summary>
public class TeamGuardMiddleware(RequestDelegate next)
{
    static readonly string[] OwnerOnly = ["/api/me/team", "/api/host/team", "/api/verification", "/api/me/become-host"];

    public async Task Invoke(HttpContext ctx)
    {
        if (ctx.User.FindFirst("actor") != null && !HttpMethods.IsGet(ctx.Request.Method))
        {
            var path = ctx.Request.Path.Value ?? "";
            if ((path.Equals("/api/me", StringComparison.OrdinalIgnoreCase) || path.Equals("/api/me/", StringComparison.OrdinalIgnoreCase))
                || OwnerOnly.Any(p => path.StartsWith(p, StringComparison.OrdinalIgnoreCase)) || path.Contains("payout", StringComparison.OrdinalIgnoreCase))
            {
                ctx.Response.StatusCode = 403;
                await ctx.Response.WriteAsJsonAsync(new { error = "owner_only" });
                return;
            }
        }
        await next(ctx);
    }
}

public static class Saudi
{
    public static DateTime Now => DateTime.UtcNow.AddHours(3);
    public static DateOnly Today => DateOnly.FromDateTime(Now);
}

/// <summary>Referral rewards: a welcome coupon for the invited guest, and one for the inviter after the friend's first completed stay.</summary>
public class ReferralService(AppDb db, PricingService pricing, Notifier notify)
{
    const string Alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    static string Random(int n) => new(Enumerable.Range(0, n).Select(_ => Alphabet[System.Security.Cryptography.RandomNumberGenerator.GetInt32(Alphabet.Length)]).ToArray());

    public async Task<string> EnsureCode(User u)
    {
        if (u.ReferralCode != null) return u.ReferralCode;
        string code;
        do code = "D" + Random(6); while (await db.Users.AnyAsync(x => x.ReferralCode == code));
        u.ReferralCode = code;
        await db.SaveChangesAsync();
        return code;
    }

    async Task<Coupon> Personal(Guid userId, string prefix, decimal percent, string note)
    {
        var c = new Coupon
        {
            Code = $"{prefix}-{Random(6)}", Kind = CouponKind.Percent, Value = percent, MaxDiscount = await pricing.Setting("referral.maxDiscount", 300),
            FundedBy = CouponFunding.Platform, UserId = userId, MaxUses = 1, MaxUsesPerUser = 1, EndsAt = DateTime.UtcNow.AddDays(90), Note = note,
        };
        db.Coupons.Add(c);
        await db.SaveChangesAsync();
        return c;
    }

    /// <summary>Called for a new account that signed up with someone's invite code.</summary>
    public async Task OnSignup(User newUser, string? inviteCode)
    {
        var code = (inviteCode ?? "").Trim().ToUpperInvariant();
        if (code.Length == 0) return;
        var inviter = await db.Users.FirstOrDefaultAsync(u => u.ReferralCode == code && u.Id != newUser.Id);
        if (inviter == null) return;
        newUser.ReferredById = inviter.Id;
        var pct = await pricing.Setting("referral.welcomePercent", 10);
        if (pct <= 0) { await db.SaveChangesAsync(); return; }
        var c = await Personal(newUser.Id, "WELCOME", pct, $"هدية دعوة من {inviter.FullName}");
        await notify.Send(newUser.Id, "هدية ترحيب 🎁", $"خصم {pct:0}% على أول حجز بالكود {c.Code}", "promo", "/bookings", external: false);
    }

    /// <summary>Rewards the inviter once, when the invited guest completes a first stay.</summary>
    public async Task OnStayCompleted(Booking b)
    {
        var guest = await db.Users.FirstOrDefaultAsync(u => u.Id == b.GuestId);
        if (guest?.ReferredById is not { } inviterId || guest.ReferralRewarded) return;
        guest.ReferralRewarded = true;
        var pct = await pricing.Setting("referral.rewardPercent", 10);
        await db.SaveChangesAsync();
        if (pct <= 0) return;
        var c = await Personal(inviterId, "THANKS", pct, $"مكافأة دعوة {guest.FullName}");
        await notify.Send(inviterId, "شكرًا لدعوتك 🎉", $"{guest.FullName} أكمل أول إقامة. لك خصم {pct:0}% بالكود {c.Code}", "promo", "/bookings", external: false);
    }
}

/// <summary>Imports busy dates from outside calendars (.ics) and builds this unit's own .ics feed.</summary>
public class CalendarSync(AppDb db, IHttpClientFactory http, ILogger<CalendarSync> log)
{
    public static List<(DateOnly From, DateOnly To, string? Summary)> Parse(string ics)
    {
        var list = new List<(DateOnly, DateOnly, string?)>();
        // Unfold continued lines (RFC 5545 3.1).
        var lines = ics.Replace("\r\n ", "").Replace("\n ", "").Split('\n').Select(l => l.TrimEnd('\r')).ToList();
        DateOnly? start = null, end = null; string? summary = null; var inEvent = false;
        foreach (var line in lines)
        {
            if (line == "BEGIN:VEVENT") { inEvent = true; start = end = null; summary = null; continue; }
            if (line == "END:VEVENT")
            {
                if (inEvent && start is { } s) list.Add((s, end is { } e && e > s ? e : s.AddDays(1), summary));
                inEvent = false; continue;
            }
            if (!inEvent) continue;
            var colon = line.IndexOf(':');
            if (colon < 0) continue;
            var name = line[..colon].Split(';')[0];
            var value = line[(colon + 1)..];
            if (name == "DTSTART") start = Date(value);
            else if (name == "DTEND") end = Date(value);
            else if (name == "SUMMARY") summary = value.Length > 120 ? value[..120] : value;
        }
        return list;
    }

    static DateOnly? Date(string v) =>
        v.Length >= 8 && DateOnly.TryParseExact(v[..8], "yyyyMMdd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var d) ? d : null;

    public async Task<string?> Sync(CalendarFeed feed)
    {
        try
        {
            var client = http.CreateClient();
            client.Timeout = TimeSpan.FromSeconds(20);
            var text = await client.GetStringAsync(feed.Url);
            if (!text.Contains("BEGIN:VCALENDAR")) throw new FormatException("not_ics");
            var today = Saudi.Today;
            var events = Parse(text).Where(e => e.To > today && e.From < today.AddYears(2)).ToList();
            await db.ExternalBlocks.Where(b => b.FeedId == feed.Id).ExecuteDeleteAsync();
            db.ExternalBlocks.AddRange(events.Select(e => new ExternalBlock { FeedId = feed.Id, PropertyId = feed.PropertyId, From = e.From, To = e.To, Summary = e.Summary }));
            feed.BlockedNights = events.Sum(e => e.To.DayNumber - e.From.DayNumber);
            feed.LastSyncedAt = DateTime.UtcNow;
            feed.LastError = null;
            await db.SaveChangesAsync();
            return null;
        }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException or FormatException or InvalidOperationException or UriFormatException)
        {
            feed.LastError = e is FormatException ? "not_ics" : "unreachable";
            feed.LastSyncedAt = DateTime.UtcNow;
            await db.SaveChangesAsync();
            log.LogInformation("Calendar feed {Id} failed: {Error}", feed.Id, feed.LastError);
            return feed.LastError;
        }
    }

    /// <summary>Confirmed stays and manual blocks, so other platforms close the same dates. Imported blocks are left out to avoid echo loops.</summary>
    public async Task<string> Export(Property p)
    {
        var today = Saudi.Today.AddDays(-30);
        var bookings = await db.Bookings.Where(b => b.PropertyId == p.Id && b.CheckOut >= today
            && (b.Status == BookingStatus.Confirmed || b.Status == BookingStatus.CheckedIn || b.Status == BookingStatus.PendingPayment || b.Status == BookingStatus.Completed))
            .Select(b => new { b.Id, b.CheckIn, b.CheckOut }).ToListAsync();
        var blocked = await db.PropertyDays.Where(d => d.PropertyId == p.Id && d.Blocked && d.Date >= today).OrderBy(d => d.Date).Select(d => d.Date).ToListAsync();
        var sb = new StringBuilder();
        sb.Append("BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Deiyar//Calendar//AR\r\nCALSCALE:GREGORIAN\r\nMETHOD:PUBLISH\r\n");
        var stamp = DateTime.UtcNow.ToString("yyyyMMdd'T'HHmmss'Z'");
        void Event(string uid, DateOnly from, DateOnly to, string summary) =>
            sb.Append($"BEGIN:VEVENT\r\nUID:{uid}@deiyar\r\nDTSTAMP:{stamp}\r\nDTSTART;VALUE=DATE:{from:yyyyMMdd}\r\nDTEND;VALUE=DATE:{to:yyyyMMdd}\r\nSUMMARY:{summary}\r\nEND:VEVENT\r\n");
        foreach (var b in bookings) Event(b.Id.ToString("N"), b.CheckIn, b.CheckOut, "Reserved");
        // Merge consecutive blocked days into ranges.
        for (var i = 0; i < blocked.Count;)
        {
            var from = blocked[i]; var to = from.AddDays(1); i++;
            while (i < blocked.Count && blocked[i] == to) { to = to.AddDays(1); i++; }
            Event($"block-{p.Id:N}-{from:yyyyMMdd}", from, to, "Not available");
        }
        sb.Append("END:VCALENDAR\r\n");
        return sb.ToString();
    }
}

/// <summary>
/// Housekeeping every 10 minutes: finish stays after check-out, send scheduled host messages, book automatic cleaning,
/// notify saved-search matches, and refresh imported calendars.
/// </summary>
public class PlatformJobs(IServiceScopeFactory scopes, ILogger<PlatformJobs> log) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        await Task.Delay(TimeSpan.FromSeconds(20), stoppingToken);
        using var timer = new PeriodicTimer(TimeSpan.FromMinutes(10));
        do
        {
            foreach (var job in new Func<IServiceProvider, Task>[] { CompleteStays, SendTemplates, AutoCleaning, SavedSearchAlerts, SyncCalendars, LicenseReminders })
            {
                try { using var scope = scopes.CreateScope(); await job(scope.ServiceProvider); }
                catch (Exception e) when (e is not OperationCanceledException) { log.LogError(e, "Platform job {Job} failed", job.Method.Name); }
            }
        } while (await timer.WaitForNextTickAsync(stoppingToken));
    }

    static async Task CompleteStays(IServiceProvider sp)
    {
        var db = sp.GetRequiredService<AppDb>();
        if (!await Endpoints.BookingOps.Flag(db, "autoCompleteBookings")) return;
        var today = Saudi.Today;
        var due = await db.Bookings.Include(b => b.Property).Where(b => (b.Status == BookingStatus.Confirmed || b.Status == BookingStatus.CheckedIn) && b.CheckOut <= today).Take(200).ToListAsync();
        var notify = sp.GetRequiredService<Notifier>();
        var referrals = sp.GetRequiredService<ReferralService>();
        foreach (var b in due)
        {
            if (CancellationService.LocalToUtc(b.CheckOut, b.Property!.CheckOutTime) > DateTime.UtcNow) continue;
            b.Status = BookingStatus.Completed;
            await db.SaveChangesAsync();
            await notify.Send(b.GuestId, "ما رأيك في إقامتك؟", $"قيّم {b.Property.Title} وأخبرنا عن تجربتك", "review", "/bookings", external: false);
            await referrals.OnStayCompleted(b);
        }
    }

    static async Task SendTemplates(IServiceProvider sp)
    {
        var db = sp.GetRequiredService<AppDb>();
        var templates = await db.MessageTemplates.Where(t => t.IsActive).ToListAsync();
        if (templates.Count == 0) return;
        var today = Saudi.Today;
        var hostIds = templates.Select(t => t.HostId).Distinct().ToList();
        var recent = DateTime.UtcNow.AddDays(-1);
        var bookings = await db.Bookings.Include(b => b.Property).Include(b => b.Guest)
            .Where(b => hostIds.Contains(b.Property!.HostId) && b.Status != BookingStatus.Cancelled && b.Status != BookingStatus.PendingPayment
                && ((b.CheckOut >= today.AddDays(-2) && b.CheckIn <= today.AddDays(2)) || b.ConfirmedAt > recent))
            .ToListAsync();
        var sent = (await db.MessageTemplatesSent.Where(s => bookings.Select(b => b.Id).Contains(s.BookingId)).ToListAsync()).Select(s => (s.TemplateId, s.BookingId)).ToHashSet();
        var hub = sp.GetRequiredService<Microsoft.AspNetCore.SignalR.IHubContext<Hubs.NotificationHub>>();
        foreach (var b in bookings)
            foreach (var t in templates.Where(t => t.HostId == b.Property!.HostId && (t.PropertyId == null || t.PropertyId == b.PropertyId)))
            {
                if (sent.Contains((t.Id, b.Id))) continue;
                var due = t.Trigger switch
                {
                    TemplateTrigger.BookingConfirmed => b.ConfirmedAt > recent,
                    TemplateTrigger.DayBeforeCheckIn => today >= b.CheckIn.AddDays(-1) && today < b.CheckOut,
                    TemplateTrigger.CheckInDay => today >= b.CheckIn && today < b.CheckOut,
                    TemplateTrigger.CheckOutDay => today >= b.CheckOut && today <= b.CheckOut.AddDays(1),
                    TemplateTrigger.AfterCheckOut => b.Status == BookingStatus.Completed && today <= b.CheckOut.AddDays(2),
                    _ => false,
                };
                // Moments already in the past when the booking was made are skipped instead of sent late.
                if (!due || (t.Trigger == TemplateTrigger.DayBeforeCheckIn && b.CreatedAt > CancellationService.LocalToUtc(b.CheckIn, b.Property!.CheckInTime))) continue;
                var body = t.Body.Replace("{guest}", b.Guest?.FullName ?? "").Replace("{property}", b.Property!.Title)
                    .Replace("{checkin}", $"{b.CheckIn:yyyy-MM-dd} {b.Property.CheckInTime}").Replace("{checkout}", $"{b.CheckOut:yyyy-MM-dd} {b.Property.CheckOutTime}").Replace("{code}", b.Code);
                var m = new Message { SenderId = b.Property.HostId, ReceiverId = b.GuestId, PropertyId = b.PropertyId, Body = body };
                db.Messages.Add(m);
                db.MessageTemplatesSent.Add(new MessageTemplateSent { TemplateId = t.Id, BookingId = b.Id });
                await db.SaveChangesAsync();
                await hub.Clients.Group(b.GuestId.ToString()).SendAsync("message", new { m.Id, m.SenderId, m.ReceiverId, m.Body, m.CreatedAt, m.PropertyId });
            }
    }

    static async Task AutoCleaning(IServiceProvider sp)
    {
        var db = sp.GetRequiredService<AppDb>();
        var today = Saudi.Today;
        var bookings = await db.Bookings.Include(b => b.Property)
            .Where(b => b.Property!.AutoCleaningServiceId != null && (b.Status == BookingStatus.Confirmed || b.Status == BookingStatus.CheckedIn) && b.CheckOut >= today && b.CheckOut <= today.AddDays(14))
            .ToListAsync();
        var notify = sp.GetRequiredService<Notifier>();
        foreach (var b in bookings)
        {
            var tag = $"auto:{b.Code}";
            if (await db.ServiceBookings.AnyAsync(s => s.PropertyId == b.PropertyId && s.Notes != null && s.Notes.StartsWith(tag))) continue;
            var service = await db.Services.FirstOrDefaultAsync(s => s.Id == b.Property!.AutoCleaningServiceId && s.IsActive);
            if (service == null) continue;
            var at = CancellationService.LocalToUtc(b.CheckOut, b.Property!.CheckOutTime).AddMinutes(30);
            db.ServiceBookings.Add(new ServiceBooking
            {
                ServiceId = service.Id, HostId = b.Property.HostId, PropertyId = b.PropertyId, ScheduledAt = at, Price = service.Price,
                Notes = $"{tag} · تنظيف تلقائي بعد مغادرة الحجز {b.Code}",
            });
            await db.SaveChangesAsync();
            await notify.Send(service.ProviderId, "طلب تنظيف جديد", $"تنظيف {b.Property.Title} يوم {b.CheckOut:yyyy-MM-dd} بعد {b.Property.CheckOutTime}", "service", "/provider/bookings");
        }
    }

    static async Task SavedSearchAlerts(IServiceProvider sp)
    {
        var db = sp.GetRequiredService<AppDb>();
        var searches = await db.SavedSearches.Where(s => s.LastCheckedAt < DateTime.UtcNow.AddHours(-6)).Take(200).ToListAsync();
        var notify = sp.GetRequiredService<Notifier>();
        foreach (var s in searches)
        {
            var q = Microsoft.AspNetCore.WebUtilities.QueryHelpers.ParseQuery(s.Query);
            var props = db.Properties.Where(p => p.Status == PropertyStatus.Approved && p.CreatedAt > s.LastCheckedAt);
            if (int.TryParse(q.GetValueOrDefault("cityId"), out var city)) props = props.Where(p => p.CityId == city);
            if (int.TryParse(q.GetValueOrDefault("typeId"), out var type)) props = props.Where(p => p.TypeId == type);
            if (decimal.TryParse(q.GetValueOrDefault("maxPrice"), out var max)) props = props.Where(p => p.PricePerNight <= max);
            if (int.TryParse(q.GetValueOrDefault("guests"), out var guests)) props = props.Where(p => p.Capacity >= guests);
            var count = await props.CountAsync();
            s.LastCheckedAt = DateTime.UtcNow;
            await db.SaveChangesAsync();
            if (count > 0) await notify.Send(s.UserId, "أماكن جديدة تناسب بحثك", $"{count} مكان جديد يطابق \"{s.Name}\"", "search", "/search?" + s.Query, external: false);
        }
    }

    static async Task SyncCalendars(IServiceProvider sp)
    {
        var db = sp.GetRequiredService<AppDb>();
        var sync = sp.GetRequiredService<CalendarSync>();
        foreach (var f in await db.CalendarFeeds.Where(f => f.LastSyncedAt == null || f.LastSyncedAt < DateTime.UtcNow.AddHours(-1)).Take(50).ToListAsync())
            await sync.Sync(f);
    }

    static async Task LicenseReminders(IServiceProvider sp)
    {
        var db = sp.GetRequiredService<AppDb>();
        // Once a day, around 9 am Saudi time.
        if (Saudi.Now.Hour != 9 || Saudi.Now.Minute >= 10) return;
        var soon = Saudi.Today.AddDays(30);
        var notify = sp.GetRequiredService<Notifier>();
        foreach (var p in await db.Properties.Where(p => p.TourismLicenseExpiry != null && (p.TourismLicenseExpiry == soon || p.TourismLicenseExpiry == Saudi.Today)).ToListAsync())
            await notify.Send(p.HostId, "ترخيص السياحة", $"ترخيص وزارة السياحة لـ {p.Title} ينتهي في {p.TourismLicenseExpiry:yyyy-MM-dd}. جدّده لتبقى الوحدة منشورة.", "listing", $"/host/properties/{p.Id}");
    }
}
