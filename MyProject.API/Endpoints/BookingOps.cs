using Microsoft.EntityFrameworkCore;
using MyProject.API.Data;
using MyProject.API.Services;

namespace MyProject.API.Endpoints;

/// <summary>Booking actions shared by the guest, host and admin endpoints so every path applies the same policy and ledger rules.</summary>
public static class BookingOps
{
    public static readonly Dictionary<string, string> DefaultSettings = new()
    {
        ["hostCommissionPercent"] = "0",
        ["minPropertyImages"] = "1",
        ["requirePropertyPermit"] = "true",
        ["requireVerifiedGuestToBook"] = "true",
    };

    /// <summary>The four platform policies hosts choose from (Gathern style). Deadlines count back from 12:00 noon on the check-in date.</summary>
    static readonly (string En, string Ar, string Desc, int Rec, int? GuestHours, bool CanCancel, bool IsDefault)[] PlatformPolicies =
    [
        ("Free", "مجانًا", "عندما يقوم الضيف بإلغاء كامل الحجز في أي وقت قبل الساعة 12 ظهرًا بتاريخ الدخول يسترجع كامل المبلغ.", 0, 0, true, false),
        ("Flexible", "مرن", "عندما يقوم الضيف بإلغاء الحجز قبل يوم الدخول بيومين (48 ساعة) يسترجع كامل المبلغ.", 1, 48, true, true),
        ("Moderate", "معتدل", "عندما يقوم الضيف بإلغاء الحجز قبل يوم الدخول بأربعة أيام يسترجع كامل المبلغ.", 0, 96, true, false),
        ("Strict", "صارم", "لا يسترجع الضيف المبلغ ولا يُسمح له بإلغاء الحجز أو تعديل الليالي.", -1, null, false, false),
    ];

    /// <summary>
    /// Creates any missing platform policy (matched by English name) so units always have real rules:
    /// without a policy a guest cancellation would refund nothing, contradicting the free-cancellation promise.
    /// The host cancelling always refunds the guest in full.
    /// </summary>
    public static async Task EnsureDefaultPolicy(AppDb db)
    {
        var existing = await db.CancellationPolicies.Include(x => x.Rules).ToListAsync();
        // The interim "مرنة" policy auto-created before the four existed is upgraded in place (same English name).
        var interim = existing.FirstOrDefault(x => x.NameEn == "Flexible" && x.DeadlineHour == null && x.Description.StartsWith("إلغاء مجاني حتى 48 ساعة"));
        if (interim != null) { db.CancellationRules.RemoveRange(interim.Rules); existing.Remove(interim); }
        var hasDefault = existing.Any(x => x.IsDefault && x.IsActive);
        for (var i = 0; i < PlatformPolicies.Length; i++)
        {
            var d = PlatformPolicies[i];
            if (existing.Any(x => x.NameEn == d.En)) continue;
            var policy = d.En == "Flexible" && interim != null ? interim : new CancellationPolicy();
            policy.NameEn = d.En; policy.NameAr = d.Ar; policy.Description = d.Desc; policy.Recommendation = d.Rec;
            policy.DeadlineHour = 12; policy.GuestCanCancel = d.CanCancel; policy.SortOrder = i + 1; policy.IsActive = true;
            policy.IsDefault = d.IsDefault ? !hasDefault || policy == interim : false;
            policy.Rules = [new() { CancelledBy = CancelledBy.Host, MinHoursBeforeCheckIn = 0, RefundPercent = 100 }];
            if (d.GuestHours is { } gh) policy.Rules.Add(new() { CancelledBy = CancelledBy.Guest, MinHoursBeforeCheckIn = gh, RefundPercent = 100 });
            if (policy.Id == 0) db.CancellationPolicies.Add(policy);
        }
        await db.SaveChangesAsync();
    }

    public static async Task EnsureSettings(AppDb db)
    {
        var keys = await db.Settings.Select(s => s.Key).ToListAsync();
        foreach (var (k, v) in DefaultSettings.Where(d => !keys.Contains(d.Key))) db.Settings.Add(new Setting { Key = k, Value = v });
        await db.SaveChangesAsync();
    }

    public static async Task<bool> Flag(AppDb db, string key) =>
        (await db.Settings.FindAsync(key))?.Value is { } v ? v.Equals("true", StringComparison.OrdinalIgnoreCase) || v == "1" : DefaultSettings.GetValueOrDefault(key) == "true";

    /// <summary>False when the unit's policy (or the platform default) is strict.</summary>
    public static async Task<bool> GuestCanCancel(AppDb db, Booking b)
    {
        var p = b.Property ?? await db.Properties.FindAsync(b.PropertyId);
        var policy = p?.CancellationPolicyId is { } id
            ? await db.CancellationPolicies.FirstOrDefaultAsync(x => x.Id == id)
            : await db.CancellationPolicies.FirstOrDefaultAsync(x => x.IsDefault && x.IsActive);
        return policy?.GuestCanCancel ?? true;
    }

    public static async Task<IResult> Cancel(Booking b, CancelledBy by, Guid actor, string? reason, AppDb db, CancellationService cancellation, LedgerService ledger, Notifier notify, PaymentService payments)
    {
        if (b.Status is not (BookingStatus.Confirmed or BookingStatus.PendingPayment))
            return Results.BadRequest(new { error = "cannot_cancel" });
        if (by != CancelledBy.Guest && string.IsNullOrWhiteSpace(reason)) return Results.BadRequest(new { error = "reason_required" });
        if (by == CancelledBy.Guest && b.Status == BookingStatus.Confirmed && !await GuestCanCancel(db, b)) return Results.BadRequest(new { error = "cancellation_not_allowed" });
        if (b.Status == BookingStatus.PendingPayment)
        {
            await payments.CancelUnpaid(b, by, actor, reason);
            return Results.Ok(new { b.Refund, penalty = 0m, compensation = 0m, rule = "الحجز ما تم دفعه" });
        }
        var p = b.Property ?? await db.Properties.FindAsync(b.PropertyId);
        var o = await cancellation.Compute(b, p!, by, DateTime.UtcNow);
        b.Status = BookingStatus.Cancelled;
        b.CancelledBy = by; b.CancelledById = actor; b.CancelledAt = DateTime.UtcNow; b.CancellationReason = reason?.Trim();
        b.Refund = o.Refund; b.CancellationPenalty = o.Penalty; b.CancellationCompensation = o.Compensation;
        b.CancellationRuleApplied = o.RuleText; b.CancellationPolicyId = o.PolicyId;
        b.DepositReleased = true; // the deposit goes back as part of the refund
        ledger.OnCancelled(b, p!.HostId, o, actor);
        await db.SaveChangesAsync();
        await payments.RefundOnCancel(b, o.Refund, actor);

        var who = by switch { CancelledBy.Guest => "الضيف", CancelledBy.Host => "المالك", _ => "إدارة المنصة" };
        await notify.Send(b.GuestId, "انلغى الحجز", $"{who} ألغى الحجز {b.Code}. اللي بيرجع لك: {o.Refund:0.##} ر.س" + (o.Compensation > 0 && by == CancelledBy.Host ? $" + تعويض {o.Compensation:0.##} ر.س" : ""), "booking", "/bookings");
        await notify.Send(p.HostId, "انلغى حجز", $"{who} ألغى الحجز {b.Code} على {p.Title}" + (o.Penalty > 0 && by == CancelledBy.Host ? $". غرامة الإلغاء: {o.Penalty:0.##} ر.س" : ""), "booking", "/host/bookings", subject: p.Title);
        return Results.Ok(new { b.Refund, penalty = o.Penalty, compensation = o.Compensation, rule = o.RuleText });
    }

    /// <summary>Returns the deposit after the stay, once the host's claim window is over and no host claim is still open.</summary>
    public static async Task<string?> CanReleaseDeposit(Booking b, AppDb db)
    {
        if (b.DepositReleased || b.Deposit <= 0) return "nothing_to_release";
        if (b.Status is BookingStatus.Cancelled or BookingStatus.PendingPayment) return "nothing_to_release";
        var end = CancellationService.LocalToUtc(b.CheckOut, b.Property!.CheckOutTime);
        if (DateTime.UtcNow < end.AddHours(ClaimEndpoints.HostClaimWindowHours)) return "claim_window_open";
        if (await db.Claims.AnyAsync(c => c.BookingId == b.Id && c.ClaimantRole == ClaimantRole.Host && c.Status == ClaimStatus.UnderReview)) return "claim_open";
        return null;
    }
}
