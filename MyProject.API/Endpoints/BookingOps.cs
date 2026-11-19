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
        ["requireVerifiedGuestToBook"] = "false",
    };

    public static async Task EnsureSettings(AppDb db)
    {
        var keys = await db.Settings.Select(s => s.Key).ToListAsync();
        foreach (var (k, v) in DefaultSettings.Where(d => !keys.Contains(d.Key))) db.Settings.Add(new Setting { Key = k, Value = v });
        await db.SaveChangesAsync();
    }

    public static async Task<bool> Flag(AppDb db, string key) =>
        (await db.Settings.FindAsync(key))?.Value is { } v ? v.Equals("true", StringComparison.OrdinalIgnoreCase) || v == "1" : DefaultSettings.GetValueOrDefault(key) == "true";

    public static async Task<IResult> Cancel(Booking b, CancelledBy by, Guid actor, string? reason, AppDb db, CancellationService cancellation, LedgerService ledger, Notifier notify, PaymentService payments)
    {
        if (b.Status is not (BookingStatus.Confirmed or BookingStatus.PendingPayment))
            return Results.BadRequest(new { error = "cannot_cancel" });
        if (by != CancelledBy.Guest && string.IsNullOrWhiteSpace(reason)) return Results.BadRequest(new { error = "reason_required" });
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
        await notify.Send(p.HostId, "انلغى حجز", $"{who} ألغى الحجز {b.Code} على {p.Title}" + (o.Penalty > 0 && by == CancelledBy.Host ? $". غرامة الإلغاء: {o.Penalty:0.##} ر.س" : ""), "booking", "/host/bookings");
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
