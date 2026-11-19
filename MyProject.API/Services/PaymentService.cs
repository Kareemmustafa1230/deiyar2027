using Microsoft.EntityFrameworkCore;
using MyProject.API.Data;

namespace MyProject.API.Services;

public static class DbLocks
{
    /// <summary>Serializes work on one key (a property's calendar, an owner's balance) until the surrounding transaction ends.</summary>
    public static Task Advisory(this AppDb db, string key) =>
        db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock(hashtextextended({key}::text, 0))");
}

/// <summary>
/// Starts payments, confirms them only from the gateway's own records, and issues refunds.
/// Every state change runs in a transaction holding a row lock, so repeated webhooks and page refreshes have no second effect.
/// </summary>
public class PaymentService(AppDb db, IPaymentGateway gateway, LedgerService ledger, CouponService coupons, Notifier notify, PricingService pricing, IConfiguration config, ILogger<PaymentService> log)
{
    public const int HoldMinutes = 15;

    public static string NewReference(string prefix) => $"{prefix}{DateTime.UtcNow:yyMMdd}{Guid.NewGuid():N}"[..(prefix.Length + 18)].ToUpperInvariant();

    /// <summary>Creates the hosted checkout for an amount the server has already calculated.</summary>
    public async Task<Payment> Start(Booking b, PaymentPurpose purpose, decimal amount, PaymentMethod method, string returnBase, DateOnly? newIn = null, DateOnly? newOut = null)
    {
        var now = DateTime.UtcNow;
        var open = await db.Payments.FirstOrDefaultAsync(x => x.BookingId == b.Id && x.Purpose == purpose && x.Status == PaymentStatus.Initiated && x.Amount == amount
            && x.NewCheckIn == newIn && x.NewCheckOut == newOut && x.ExpiresAt > now.AddMinutes(1) && x.CheckoutUrl != null);
        if (open != null) return open;

        var p = new Payment
        {
            Reference = NewReference("PM"), BookingId = b.Id, GuestId = b.GuestId, Purpose = purpose, Method = method, Provider = gateway.Name, Amount = amount,
            ExpiresAt = b.HoldExpiresAt ?? now.AddMinutes(HoldMinutes), NewCheckIn = newIn, NewCheckOut = newOut,
        };
        db.Payments.Add(p);
        await db.SaveChangesAsync();
        var back = $"{returnBase.TrimEnd('/')}/payment/return?ref={p.Reference}";
        var callback = $"{(config["Payments:PublicApiUrl"] ?? returnBase).TrimEnd('/')}/api/payments/webhook/{gateway.Name}";
        var checkout = await gateway.CreateCheckout(new(p.Reference, GatewayMoney.ToMinor(amount), p.Currency, $"حجز {b.Code} على ديار", callback, back, back, p.ExpiresAt));
        p.ProviderInvoiceId = checkout.InvoiceId;
        p.CheckoutUrl = checkout.Url;
        p.UpdatedAt = DateTime.UtcNow;
        await db.SaveChangesAsync();
        return p;
    }

    /// <summary>Asks the gateway for the truth about a payment and applies it. This is the only road to "paid".</summary>
    public async Task<PaymentStatus> Sync(Guid paymentId, CancellationToken ct = default)
    {
        var p = await db.Payments.AsNoTracking().FirstAsync(x => x.Id == paymentId, ct);
        if (p.ProviderInvoiceId == null) return p.Status;
        return await Apply(paymentId, await gateway.Fetch(p.ProviderInvoiceId, ct));
    }

    public async Task<PaymentStatus> Apply(Guid paymentId, GatewayState state)
    {
        var after = new List<Func<Task>>();
        var refunds = new List<Guid>();
        PaymentStatus result;
        db.ChangeTracker.Clear();
        await using (var tx = await db.Database.BeginTransactionAsync())
        {
            await db.Database.ExecuteSqlInterpolatedAsync($"""SELECT 1 FROM "Payments" WHERE "Id" = {paymentId} FOR UPDATE""");
            var p = await db.Payments.FirstAsync(x => x.Id == paymentId);
            var b = await db.Bookings.Include(x => x.Property).FirstAsync(x => x.Id == p.BookingId);
            await db.Advisory($"property:{b.PropertyId}");

            if (p.Status is PaymentStatus.Initiated or PaymentStatus.Failed or PaymentStatus.Expired or PaymentStatus.Cancelled)
            {
                if (state.Status is GatewayStatus.Paid or GatewayStatus.Refunded) await OnPaid(p, b, state, after, refunds);
                else if (state.Status is GatewayStatus.Failed or GatewayStatus.Cancelled or GatewayStatus.Expired && p.Status == PaymentStatus.Initiated) await OnNotPaid(p, b, state, after);
            }
            p.UpdatedAt = DateTime.UtcNow;
            await db.SaveChangesAsync();
            await tx.CommitAsync();
            result = p.Status;
        }
        foreach (var refund in refunds) await ProcessRefund(refund);
        foreach (var action in after) await action();
        return result;
    }

    async Task OnPaid(Payment p, Booking b, GatewayState state, List<Func<Task>> after, List<Guid> refunds)
    {
        if (state.AmountMinor != GatewayMoney.ToMinor(p.Amount) || !string.Equals(state.Currency, p.Currency, StringComparison.OrdinalIgnoreCase))
        {
            p.Status = PaymentStatus.NeedsReview;
            p.FailureReason = "amount_or_currency_mismatch";
            log.LogError("Payment {Reference} did not match the gateway's amount or currency", p.Reference);
            after.Add(() => NotifyAdmins("دفعة تحتاج مراجعة", $"الدفعة {p.Reference} لا تطابق مبلغ الحجز {b.Code}.", "/admin/finance?tab=payments"));
            return;
        }
        p.Status = PaymentStatus.Paid;
        p.PaidAt = DateTime.UtcNow;
        p.ProviderPaymentId = state.PaymentId;
        p.GatewayFee = GatewayMoney.FromMinor(state.FeeMinor);
        p.FailureReason = null;
        var hostId = b.Property!.HostId;
        var feeBearer = await pricing.TextSetting("gatewayFeeBearer", "platform");
        ledger.OnGatewayFee(b, hostId, p, feeBearer == "host");
        b.GatewayFee += p.GatewayFee;

        var (start, end) = p.Purpose == PaymentPurpose.Booking ? (b.CheckIn, b.CheckOut)
            : p.Purpose == PaymentPurpose.Extension ? (b.CheckOut, p.NewCheckOut!.Value) : (p.NewCheckIn!.Value, p.NewCheckOut!.Value);
        var free = await pricing.IsAvailable(b.PropertyId, start, end, b.Id);
        var usable = p.Purpose == PaymentPurpose.Booking
            ? b.Status == BookingStatus.PendingPayment ? free || b.HoldExpiresAt > DateTime.UtcNow : b.CancelledBy == null && b.Status == BookingStatus.Cancelled && free
            : b.Status is BookingStatus.Confirmed or BookingStatus.CheckedIn && free;

        if (!usable)
        {
            ledger.OnUnappliedPayment(b, p);
            refunds.Add(QueueRefund(p, p.Amount, "الدفعة وصلت بعد ما راحت التواريخ", null).Id);
            after.Add(() => notify.Send(b.GuestId, "راح نرجّع لك المبلغ", $"التواريخ ما عادت متاحة للحجز {b.Code}، وبنرجّع المبلغ كامل.", "payment", "/bookings"));
            return;
        }
        if (p.Purpose == PaymentPurpose.Booking)
        {
            b.Status = BookingStatus.Confirmed;
            b.HoldExpiresAt = null;
            b.ConfirmedAt = DateTime.UtcNow;
            b.CancelledAt = null;
            b.CancellationReason = null;
            ledger.OnBookingPaid(b, hostId, p);
            after.Add(() => notify.Send(b.GuestId, "تأكد حجزك 🎉", $"وصلتنا دفعتك وتأكد حجزك {b.Code} في {b.Property.Title} من {b.CheckIn} إلى {b.CheckOut}", "booking", "/bookings"));
            after.Add(() => notify.Send(hostId, "حجز جديد مدفوع", $"الحجز {b.Code} على {b.Property.Title} ({b.Nights} ليالي). صافي مستحقك {b.HostShare:0.##} ر.س", "booking", "/host/wallet"));
        }
        else
        {
            await ApplyStayChange(b, p);
            after.Add(() => notify.Send(b.GuestId, "تعدّل حجزك", $"وصلتنا الدفعة وصار حجزك {b.Code} من {b.CheckIn} إلى {b.CheckOut}", "booking", "/bookings"));
            after.Add(() => notify.Send(hostId, "تغيّر موعد حجز", $"الحجز {b.Code} صار من {b.CheckIn} إلى {b.CheckOut}", "booking", "/host/bookings"));
        }
    }

    /// <summary>Applies a paid date change or extension, recording the difference in the ledger.</summary>
    async Task ApplyStayChange(Booking b, Payment p)
    {
        var (oldTotal, oldFee, oldVat, oldExtra, oldEarning) = (b.Total, b.ServiceFee, b.Vat, b.ExtraFees, b.HostShare);
        if (p.Purpose == PaymentPurpose.Extension)
        {
            var q = await pricing.QuoteAsync(b.Property!, b.CheckOut, p.NewCheckOut!.Value);
            b.HostCommission += BookingPricing.Money(q.Subtotal * b.CommissionPercent / 100m);
            b.CheckOut = p.NewCheckOut.Value;
            b.Subtotal += q.Subtotal; b.ServiceFee += q.ServiceFee; b.Vat += q.Vat;
            b.Total = oldTotal + p.Amount;
            ledger.OnAmountsChanged(b, b.Property!.HostId, oldTotal, oldFee, oldVat, oldExtra, oldEarning, "تمديد", p);
            return;
        }
        var change = await pricing.DateChange(b, p.NewCheckIn!.Value, p.NewCheckOut!.Value);
        change.ApplyTo(b);
        ledger.OnAmountsChanged(b, b.Property!.HostId, oldTotal, oldFee, oldVat, oldExtra, oldEarning, "تعديل موعد", p);
    }

    async Task OnNotPaid(Payment p, Booking b, GatewayState state, List<Func<Task>> after)
    {
        p.Status = state.Status switch { GatewayStatus.Failed => PaymentStatus.Failed, GatewayStatus.Expired => PaymentStatus.Expired, _ => PaymentStatus.Cancelled };
        p.FailureReason = state.Failure ?? state.Status.ToString().ToLowerInvariant();
        if (p.Purpose == PaymentPurpose.Booking && b.Status == BookingStatus.PendingPayment && state.Status != GatewayStatus.Failed) await ReleaseHold(b, "payment_not_completed");
        after.Add(() => notify.Send(b.GuestId, "ما اكتملت الدفعة", $"دفعة الحجز {b.Code} ما اكتملت، وما انخصم منك شي عن طريقنا. تقدر تحاول مرة ثانية.", "payment", "/bookings"));
    }

    public async Task ReleaseHold(Booking b, string reason)
    {
        b.Status = BookingStatus.Cancelled;
        b.CancelledAt = DateTime.UtcNow;
        b.CancellationReason = reason;
        b.HoldExpiresAt = null;
        await coupons.Release(b.Id);
    }

    /// <summary>Frees the dates of bookings whose payment window has ended.</summary>
    public async Task ExpireHolds(CancellationToken ct = default)
    {
        var now = DateTime.UtcNow;
        var ids = await db.Bookings.Where(b => b.Status == BookingStatus.PendingPayment && b.HoldExpiresAt != null && b.HoldExpiresAt < now).Select(b => b.Id).Take(100).ToListAsync(ct);
        foreach (var id in ids)
        {
            db.ChangeTracker.Clear();
            var open = await db.Payments.AsNoTracking().Where(p => p.BookingId == id && p.Status == PaymentStatus.Initiated).Select(p => p.Id).ToListAsync(ct);
            foreach (var paymentId in open) await Sync(paymentId, ct);
            db.ChangeTracker.Clear();
            await using var tx = await db.Database.BeginTransactionAsync(ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"""SELECT 1 FROM "Bookings" WHERE "Id" = {id} FOR UPDATE""", ct);
            var b = await db.Bookings.FirstAsync(x => x.Id == id, ct);
            if (b.Status == BookingStatus.PendingPayment)
            {
                await ReleaseHold(b, "payment_expired");
                await db.Payments.Where(p => p.BookingId == id && p.Status == PaymentStatus.Initiated).ExecuteUpdateAsync(s => s.SetProperty(p => p.Status, PaymentStatus.Expired).SetProperty(p => p.UpdatedAt, now), ct);
            }
            await db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
        }
    }

    /// <summary>Catches payments whose webhook never arrived, and refunds left unfinished by an outage.</summary>
    public async Task Reconcile(CancellationToken ct = default)
    {
        var since = DateTime.UtcNow.AddMinutes(-2);
        var open = await db.Payments.AsNoTracking().Where(p => p.Status == PaymentStatus.Initiated && p.CreatedAt < since && p.ProviderInvoiceId != null).OrderBy(p => p.UpdatedAt).Select(p => p.Id).Take(50).ToListAsync(ct);
        foreach (var id in open)
        {
            try { await Sync(id, ct); }
            catch (Exception e) when (e is HttpRequestException or TaskCanceledException or KeyNotFoundException) { log.LogWarning("Could not reconcile a payment: {Kind}", e.GetType().Name); }
        }
        var stuck = DateTime.UtcNow.AddMinutes(-5);
        var refunds = await db.PaymentRefunds.AsNoTracking().Where(r => r.Status == RefundStatus.Pending || (r.Status == RefundStatus.Processing && r.UpdatedAt < stuck)).Select(r => r.Id).Take(50).ToListAsync(ct);
        foreach (var id in refunds) await ProcessRefund(id, ct);
    }

    public PaymentRefund QueueRefund(Payment p, decimal amount, string reason, Guid? actor)
    {
        var refund = new PaymentRefund { Reference = NewReference("RF"), PaymentId = p.Id, BookingId = p.BookingId, Amount = amount, Reason = reason, CreatedById = actor };
        db.PaymentRefunds.Add(refund);
        return refund;
    }

    /// <summary>Splits a refund across the booking's settled payments, newest first. Returns what could not be covered by the gateway.</summary>
    public async Task<(List<PaymentRefund> Refunds, decimal Uncovered)> QueueBookingRefund(Guid bookingId, decimal amount, string reason, Guid? actor)
    {
        var paid = await db.Payments.Where(p => p.BookingId == bookingId && (p.Status == PaymentStatus.Paid || p.Status == PaymentStatus.PartiallyRefunded)).OrderByDescending(p => p.PaidAt).ToListAsync();
        var queued = await db.PaymentRefunds.Where(r => r.BookingId == bookingId && r.Status != RefundStatus.Failed).GroupBy(r => r.PaymentId).Select(g => new { g.Key, sum = g.Sum(r => r.Amount) }).ToListAsync();
        var left = amount;
        var refunds = new List<PaymentRefund>();
        foreach (var p in paid)
        {
            var room = p.Amount - (queued.FirstOrDefault(q => q.Key == p.Id)?.sum ?? 0);
            var part = Math.Min(room, left);
            if (part <= 0) continue;
            refunds.Add(QueueRefund(p, part, reason, actor));
            left -= part;
        }
        return (refunds, left);
    }

    /// <summary>
    /// Sends one refund. The gateway's running refund total decides how much is still owed, so a retry after a timeout never pays twice.
    /// </summary>
    public async Task ProcessRefund(Guid refundId, CancellationToken ct = default)
    {
        var stuck = DateTime.UtcNow.AddMinutes(-5);
        var claimed = await db.PaymentRefunds.Where(r => r.Id == refundId && (r.Status == RefundStatus.Pending || (r.Status == RefundStatus.Processing && r.UpdatedAt < stuck)))
            .ExecuteUpdateAsync(s => s.SetProperty(r => r.Status, RefundStatus.Processing).SetProperty(r => r.UpdatedAt, DateTime.UtcNow), ct);
        if (claimed == 0) return;
        db.ChangeTracker.Clear();
        var refund = await db.PaymentRefunds.Include(r => r.Payment).FirstAsync(r => r.Id == refundId, ct);
        var p = refund.Payment!;
        GatewayRefundResult result;
        try
        {
            var state = await gateway.Fetch(p.ProviderInvoiceId!, ct);
            var settled = await db.PaymentRefunds.Where(r => r.PaymentId == p.Id && r.Status == RefundStatus.Succeeded).SumAsync(r => (decimal?)r.Amount, ct) ?? 0;
            var owed = GatewayMoney.ToMinor(settled + refund.Amount) - state.RefundedMinor;
            result = owed <= 0 ? new(true, p.ProviderPaymentId, null) : await gateway.Refund(p.ProviderPaymentId!, owed, ct);
        }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException)
        {
            log.LogWarning("Refund {Reference} will be retried: {Kind}", refund.Reference, e.GetType().Name);
            return;
        }

        var booking = await db.Bookings.FirstAsync(b => b.Id == refund.BookingId, ct);
        refund.UpdatedAt = DateTime.UtcNow;
        if (!result.Succeeded)
        {
            refund.Status = RefundStatus.Failed;
            refund.FailureReason = result.Error;
            await db.SaveChangesAsync(ct);
            await NotifyAdmins("فشل استرداد", $"استرداد {refund.Amount:0.##} ر.س للحجز {booking.Code} ما نجح ويحتاج متابعة.", "/admin/finance?tab=payments");
            return;
        }
        refund.Status = RefundStatus.Succeeded;
        refund.ProviderReference = result.Reference;
        p.RefundedAmount += refund.Amount;
        p.Status = p.RefundedAmount >= p.Amount ? PaymentStatus.Refunded : PaymentStatus.PartiallyRefunded;
        p.UpdatedAt = DateTime.UtcNow;
        ledger.OnRefundSent(booking, p, refund);
        await db.SaveChangesAsync(ct);
        await notify.Send(booking.GuestId, "رجع لك المبلغ", $"أرجعنا {refund.Amount:0.##} ر.س عن الحجز {booking.Code} لوسيلة الدفع نفسها.", "payment", "/bookings");
    }

    /// <summary>Finance takes over a refund the gateway refused; the money goes out as a tracked bank transfer.</summary>
    public async Task<bool> MoveRefundToManual(Guid refundId, Guid actor)
    {
        await using var tx = await db.Database.BeginTransactionAsync();
        await db.Database.ExecuteSqlInterpolatedAsync($"""SELECT 1 FROM "PaymentRefunds" WHERE "Id" = {refundId} FOR UPDATE""");
        var refund = await db.PaymentRefunds.FirstOrDefaultAsync(r => r.Id == refundId);
        if (refund?.Status != RefundStatus.Failed) return false;
        var booking = await db.Bookings.FirstAsync(b => b.Id == refund.BookingId);
        refund.Status = RefundStatus.Manual;
        refund.UpdatedAt = DateTime.UtcNow;
        ledger.NewTransfer(booking.GuestId, TransferKind.GuestRefund, refund.Amount, $"استرداد يدوي {refund.Reference} للحجز {booking.Code}", booking.Id, null, actor);
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        return true;
    }

    public async Task NotifyAdmins(string title, string body, string link)
    {
        foreach (var id in await db.Users.Where(u => u.Role == UserRole.Admin && u.IsActive).Select(u => u.Id).ToListAsync())
            await notify.Send(id, title, body, "payment", link);
    }
}

/// <summary>Keeps payments, holds and refunds moving even when a webhook or the guest's browser never comes back.</summary>
public class PaymentReconciler(IServiceScopeFactory scopes, ILogger<PaymentReconciler> log) : BackgroundService
{
    static readonly TimeSpan Interval = TimeSpan.FromMinutes(1);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(Interval);
        while (await timer.WaitForNextTickAsync(stoppingToken))
        {
            try
            {
                using var scope = scopes.CreateScope();
                var payments = scope.ServiceProvider.GetRequiredService<PaymentService>();
                await payments.Reconcile(stoppingToken);
                await payments.ExpireHolds(stoppingToken);
            }
            catch (Exception e) when (e is not OperationCanceledException) { log.LogError(e, "Payment reconciliation failed"); }
        }
    }
}

/// <summary>An owner's financial position, always derived from the ledger.</summary>
public record OwnerWallet(decimal TotalRevenue, decimal Commission, decimal GatewayFees, decimal RefundDeductions, decimal Penalties, decimal Compensation, decimal NetEarnings, decimal PaidOut, decimal Balance, decimal Pending, decimal OpenPayouts, decimal Available);

public class WalletService(AppDb db, PricingService pricing)
{
    /// <summary>Earnings stay pending until this many hours after check-in, leaving time for a last-minute cancellation.</summary>
    public async Task<OwnerWallet> For(Guid hostId)
    {
        var rows = await db.Ledger.Where(l => l.UserId == hostId).GroupBy(l => l.Kind).Select(g => new { g.Key, sum = g.Sum(x => x.Amount) }).ToListAsync();
        decimal S(LedgerKind k) => rows.FirstOrDefault(r => r.Key == k)?.sum ?? 0;
        var holdHours = (double)await pricing.Setting("payoutHoldHours", 24);
        var live = await db.Bookings.Where(b => b.Property!.HostId == hostId && (b.Status == BookingStatus.Confirmed || b.Status == BookingStatus.CheckedIn))
            .Select(b => new { b.CheckIn, b.Property!.CheckInTime, b.Subtotal, b.HostFundedDiscount, b.HostCommission, b.Id }).ToListAsync();
        var now = DateTime.UtcNow;
        var heldIds = live.Where(b => CancellationService.LocalToUtc(b.CheckIn, b.CheckInTime).AddHours(holdHours) > now).Select(b => b.Id).ToList();
        var heldFees = await db.Ledger.Where(l => l.UserId == hostId && l.Kind == LedgerKind.HostGatewayFee && l.BookingId != null && heldIds.Contains(l.BookingId.Value)).SumAsync(l => (decimal?)l.Amount) ?? 0;
        var pending = live.Where(b => heldIds.Contains(b.Id)).Sum(b => b.Subtotal - b.HostFundedDiscount - b.HostCommission) - heldFees;
        var open = await db.Transfers.Where(t => t.RecipientId == hostId && t.Kind == TransferKind.HostPayout && Transfer.Open.Contains(t.Status)).SumAsync(t => (decimal?)t.Amount) ?? 0;
        var net = S(LedgerKind.HostEarning) - S(LedgerKind.HostEarningReversal) - S(LedgerKind.HostPenalty) - S(LedgerKind.HostGatewayFee) + S(LedgerKind.HostCompensation);
        var paid = S(LedgerKind.TransferOut);
        var balance = net - paid;
        return new(S(LedgerKind.HostEarning) + S(LedgerKind.HostCommission), S(LedgerKind.HostCommission), S(LedgerKind.HostGatewayFee), S(LedgerKind.HostEarningReversal), S(LedgerKind.HostPenalty),
            S(LedgerKind.HostCompensation), net, paid, balance, pending, open, Math.Max(0, balance - pending - open));
    }
}
