using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using MyProject.API.Data;

namespace MyProject.API.Services;

public static class DbLocks
{
    /// <summary>Serializes work on one key (a property's calendar, an owner's balance) until the surrounding transaction ends.</summary>
    public static Task Advisory(this AppDb db, string key) =>
        db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock(hashtextextended({key}::text, 0))");
}

public record PaymentStartResult(bool Ok, string? Error, Payment? Payment);

/// <summary>
/// Starts payments and confirms bookings only once the money is verified with the provider (or approved by finance for bank transfers).
/// Marking paid/unpaid is idempotent, so repeated webhooks, page refreshes and the background sweeper never double-apply.
/// </summary>
public class PaymentService(AppDb db, IEnumerable<IPaymentGateway> gateways, IOptions<PaymentOptions> options, LedgerService ledger, CouponService coupons,
    Notifier notify, ILogger<PaymentService> log)
{
    public const string BankProvider = "bank";
    public const int HoldMinutes = 15;
    public const int BankHoldHours = 24;
    static readonly PaymentMethod[] Offered = [PaymentMethod.Card, PaymentMethod.ApplePay, PaymentMethod.Tamara, PaymentMethod.Tabby];

    PaymentOptions O => options.Value;
    public BankOptions Bank => O.Bank;
    public bool DemoActive => O.DemoMode;
    public bool BankLinked => Bank.Iban.Length > 0 && Bank.AccountName.Length > 0;
    /// <summary>True once any real gateway is linked: stay changes then go through support, since they would need a second charge.</summary>
    public bool CollectsRealMoney => gateways.Any(g => g.Linked);

    public IPaymentGateway? Linked(string key) => gateways.FirstOrDefault(g => g.Key == key && g.Linked);
    IPaymentGateway? For(PaymentMethod m) => gateways.FirstOrDefault(g => g.Linked && g.Methods.Contains(m)) ?? (DemoActive ? gateways.FirstOrDefault(g => g.Key == "demo") : null);
    IPaymentGateway? ByKey(string key) => gateways.FirstOrDefault(g => g.Key == key);

    public bool IsAvailable(PaymentMethod m) => Offered.Contains(m) && For(m) != null;

    /// <summary>Each real gateway: linked or not, test/live, and which settings are still empty (admin payments page).</summary>
    public object Gateways() => new
    {
        demoMode = O.DemoMode,
        publicBaseUrl = O.PublicBaseUrl,
        gateways = gateways.Where(g => g.Key != "demo").Select(g => new
        {
            key = g.Key, linked = g.Linked, mode = g.Mode, methods = g.Methods.Select(m => m.ToString()), missing = g.MissingSettings,
            webhook = O.PublicBaseUrl.Length > 0 ? $"{O.PublicBaseUrl.TrimEnd('/')}/api/payments/webhook/{g.Key}" : null,
        }),
    };

    public object Methods() => Offered.Select(m =>
    {
        var g = For(m);
        return new { method = m.ToString(), available = g != null, demo = g?.Key == "demo", provider = g?.Key };
    });

    public async Task<PaymentStartResult> Start(Booking b, Property prop, User guest, string baseUrl)
    {
        var gateway = For(b.PaymentMethod);
        if (gateway == null) return new(false, "payment_method_unavailable", null);
        var p = new Payment
        {
            BookingId = b.Id, GuestId = guest.Id, Method = b.PaymentMethod, Provider = gateway.Key, Amount = b.Total,
            ExpiresAt = DateTime.UtcNow.AddMinutes(HoldMinutes),
        };
        b.HoldExpiresAt = p.ExpiresAt;
        db.Payments.Add(p);
        await db.SaveChangesAsync();

        if (prop.City == null) await db.Entry(prop).Reference(x => x.City).LoadAsync();
        GatewayStart s;
        try { s = await gateway.Start(new CheckoutContext(p, b, prop, guest, baseUrl)); }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException) { log.LogWarning(e, "Gateway {Key} unreachable", gateway.Key); s = new(false, Error: "gateway_error"); }

        if (!s.Ok)
        {
            await MarkUnpaid(p, PaymentStatus.Failed, s.Error ?? "gateway_error", notifyGuest: false);
            return new(false, s.Error ?? "gateway_error", p);
        }
        p.ProviderReference = s.Reference;
        p.RedirectUrl = s.RedirectUrl;
        await db.SaveChangesAsync();
        return new(true, null, p);
    }

    /// <summary>Reads the provider's own status for a pending payment and applies it.</summary>
    public async Task Sync(Payment p)
    {
        if (p.Status != PaymentStatus.Pending || p.Provider is BankProvider or "demo" || p.ProviderReference == null) return;
        var g = ByKey(p.Provider);
        if (g == null) return;
        GatewayCheck c;
        try { c = await g.Check(p); }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException or System.Text.Json.JsonException) { log.LogWarning("Could not check payment {Id}: {Kind}", p.Id, e.GetType().Name); return; }
        if (c.Status is PaymentStatus.Paid) await MarkPaid(p, c.PaymentId, null);
        else if (c.Status is PaymentStatus.Failed or PaymentStatus.Expired) await MarkUnpaid(p, c.Status, "gateway_" + c.Status.ToString().ToLowerInvariant(), notifyGuest: true);
    }

    public async Task MarkPaid(Payment p, string? providerPaymentId, Guid? reviewerId)
    {
        if (p.Status == PaymentStatus.Paid) return;
        var b = p.Booking ?? await db.Bookings.FirstAsync(x => x.Id == p.BookingId);
        var prop = await db.Properties.FirstAsync(x => x.Id == b.PropertyId);
        p.Status = PaymentStatus.Paid;
        p.PaidAt = DateTime.UtcNow;
        p.ProviderPaymentId = providerPaymentId ?? p.ProviderPaymentId;
        p.ReviewedById = reviewerId;
        p.FailureReason = null;

        // Money arrived after the hold ran out and someone else may have the dates now: give it straight back.
        if (b.Status != BookingStatus.PendingPayment)
        {
            await db.SaveChangesAsync();
            await RefundPayment(p, p.Amount, "late_payment");
            await notify.Send(b.GuestId, "رجّعنا لك المبلغ", $"وصلت دفعة الحجز {b.Code} بعد انتهاء مهلة الحجز، فتم رد المبلغ كاملاً.", "payment", $"/payment/{p.Id}");
            return;
        }
        b.Status = BookingStatus.Confirmed;
        b.ConfirmedAt = DateTime.UtcNow;
        b.HoldExpiresAt = null;
        ledger.OnBookingPaid(b, prop.HostId);
        await db.SaveChangesAsync();
        await notify.Send(b.GuestId, "تأكد حجزك 🎉", $"تم استلام الدفع وتأكيد حجزك {b.Code} في {prop.Title} من {b.CheckIn} إلى {b.CheckOut}", "booking", "/bookings");
        var guestName = await db.Users.Where(u => u.Id == b.GuestId).Select(u => u.FullName).FirstOrDefaultAsync() ?? "";
        await notify.Send(prop.HostId, "حجز جديد مؤكد 🎉",
            $"نبارك لك حجزك الجديد، الضيف {guestName} صاحب الحجز رقم {b.Code} قام بدفع كامل المبلغ ({b.CheckIn:yyyy-MM-dd} إلى {b.CheckOut:yyyy-MM-dd}).",
            "booking", $"/host/bookings?booking={b.Id}", subject: prop.Title);
    }

    public async Task MarkUnpaid(Payment p, PaymentStatus status, string reason, bool notifyGuest)
    {
        if (p.Status != PaymentStatus.Pending) return;
        p.Status = status;
        p.FailureReason = reason;
        var b = p.Booking ?? await db.Bookings.FirstAsync(x => x.Id == p.BookingId);
        var attemptEnded = b.Status == BookingStatus.PendingPayment;
        if (b.Status == BookingStatus.PendingPayment)
        {
            b.Status = BookingStatus.Cancelled;
            b.CancelledAt = DateTime.UtcNow;
            b.CancellationReason = "payment_" + status.ToString().ToLowerInvariant();
            b.HoldExpiresAt = null;
            await coupons.Release(b.Id);
        }
        await db.SaveChangesAsync();
        // The host was told a guest started booking; tell them the attempt ended and the dates are free again.
        if (attemptEnded && await db.Properties.Where(x => x.Id == b.PropertyId).Select(x => new { x.HostId, x.Title }).FirstOrDefaultAsync() is { } host)
            await notify.Send(host.HostId, "لم يكتمل حجز", $"لم يُكمل الضيف دفع الحجز رقم {b.Code}، والتواريخ متاحة من جديد.", "booking", $"/host/bookings?booking={b.Id}", external: false, subject: host.Title);
        if (notifyGuest) await notify.Send(b.GuestId, "لم يكتمل الدفع", $"دفعة الحجز {b.Code} لم تكتمل ولم يُخصم منك شيء. يمكنك الحجز من جديد.", "payment", $"/payment/{p.Id}");
    }

    /// <summary>The guest or host cancels a booking that was never paid: nothing to refund, the dates are freed.</summary>
    public async Task CancelUnpaid(Booking b, CancelledBy by, Guid actor, string? reason)
    {
        foreach (var p in await db.Payments.Where(x => x.BookingId == b.Id && x.Status == PaymentStatus.Pending).ToListAsync())
        { p.Status = PaymentStatus.Cancelled; p.FailureReason = "booking_cancelled"; }
        b.Status = BookingStatus.Cancelled;
        b.CancelledBy = by; b.CancelledById = actor; b.CancelledAt = DateTime.UtcNow; b.CancellationReason = reason?.Trim();
        b.HoldExpiresAt = null;
        await coupons.Release(b.Id);
        await db.SaveChangesAsync();
    }

    /// <summary>Sends the cancellation refund back through the gateway that took the money. Bank payments stay with finance as a transfer.</summary>
    public async Task RefundOnCancel(Booking b, decimal amount, Guid actor)
    {
        if (amount <= 0) return;
        var left = amount;
        foreach (var p in await db.Payments.Where(x => x.BookingId == b.Id && (x.Status == PaymentStatus.Paid || x.Status == PaymentStatus.PartiallyRefunded)).OrderByDescending(x => x.PaidAt).ToListAsync())
        {
            var part = Math.Min(left, p.Amount - p.RefundedAmount);
            if (part <= 0) continue;
            if (await RefundPayment(p, part, "cancellation")) left -= part;
            if (left <= 0) break;
        }
        // Whatever went back through a gateway is settled; the GuestRefund transfer the ledger opened covers only the rest.
        var sent = amount - left;
        if (sent > 0)
        {
            var transfer = await db.Transfers.Where(t => t.BookingId == b.Id && t.Kind == TransferKind.GuestRefund && t.Status == TransferStatus.Pending).OrderByDescending(t => t.CreatedAt).FirstOrDefaultAsync();
            if (transfer != null)
            {
                if (transfer.Amount <= sent) { transfer.Status = TransferStatus.Paid; transfer.PaidAt = DateTime.UtcNow; transfer.Reference = "gateway"; transfer.Note += " · رُدّ عبر بوابة الدفع"; }
                else transfer.Amount -= sent;
            }
            await db.SaveChangesAsync();
        }
    }

    async Task<bool> RefundPayment(Payment p, decimal amount, string why)
    {
        if (p.Provider == BankProvider) { p.RefundError = "manual_refund"; await db.SaveChangesAsync(); return false; }
        var g = ByKey(p.Provider);
        string? error;
        try { error = g == null ? "unknown_provider" : await g.Refund(p, amount); }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException) { error = "gateway_unreachable"; }
        if (error != null)
        {
            p.RefundError = error;
            await db.SaveChangesAsync();
            log.LogWarning("Refund of {Amount} for payment {Id} ({Why}) failed: {Error}", amount, p.Id, why, error);
            await NotifyAdmins("استرداد يحتاج متابعة", $"تعذّر رد {amount:0.##} ر.س عبر {p.Provider}. حوّل المبلغ يدويًا من المالية.", "/admin/payments");
            return false;
        }
        p.RefundedAmount += amount;
        p.RefundError = null;
        p.Status = p.RefundedAmount >= p.Amount ? PaymentStatus.Refunded : PaymentStatus.PartiallyRefunded;
        await db.SaveChangesAsync();
        return true;
    }

    /// <summary>Frees dates held by bookings whose payment window ended (checking the gateway one last time first).</summary>
    public async Task ExpireStale()
    {
        var now = DateTime.UtcNow;
        var stale = await db.Payments.Include(p => p.Booking).Where(p => p.Status == PaymentStatus.Pending && p.ExpiresAt < now).Take(50).ToListAsync();
        foreach (var p in stale)
        {
            await Sync(p);
            if (p.Status == PaymentStatus.Pending) await MarkUnpaid(p, PaymentStatus.Expired, "expired", notifyGuest: true);
        }
    }

    /// <summary>Catches gateway payments whose webhook or return redirect never arrived.</summary>
    public async Task SyncOpen()
    {
        var since = DateTime.UtcNow.AddMinutes(-1);
        foreach (var p in await db.Payments.Include(p => p.Booking).Where(p => p.Status == PaymentStatus.Pending && p.CreatedAt < since && p.Provider != BankProvider && p.Provider != "demo").Take(50).ToListAsync())
            await Sync(p);
    }

    public async Task NotifyAdmins(string title, string body, string link)
    {
        foreach (var id in await db.Users.Where(u => u.Role == UserRole.Admin && u.IsActive).Select(u => u.Id).ToListAsync())
            await notify.Send(id, title, body, "payment", link);
    }
}

/// <summary>Every minute: verify open gateway payments and release holds that ran out.</summary>
public class PaymentSweeper(IServiceScopeFactory scopes, ILogger<PaymentSweeper> log) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromMinutes(1));
        while (await timer.WaitForNextTickAsync(stoppingToken))
        {
            try
            {
                using var scope = scopes.CreateScope();
                var payments = scope.ServiceProvider.GetRequiredService<PaymentService>();
                await payments.SyncOpen();
                await payments.ExpireStale();
            }
            catch (Exception e) when (!stoppingToken.IsCancellationRequested) { log.LogError(e, "Payment sweep failed"); }
        }
    }
}
