using System.Globalization;
using System.Numerics;
using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using MyProject.API.Data;
using MyProject.API.Services;

namespace MyProject.API.Endpoints;

public record PayoutBankReq(string BankName, string AccountName, string Iban);
public record PayoutScheduleReq(PayoutSchedule Schedule, decimal? Threshold);
public record BatchPayoutItem(Guid HostId, decimal Amount);
public record BatchPayoutReq(List<BatchPayoutItem> Items, string? Note);

/// <summary>The owner's financial area: payouts, the platform's commission invoices, monthly statements and how the owner gets paid.</summary>
public static class HostFinanceEndpoints
{
    public static readonly string[] SaudiBanks =
    [
        "مصرف الراجحي", "البنك الأهلي السعودي", "بنك الرياض", "البنك السعودي الأول (ساب)", "البنك العربي الوطني", "بنك البلاد", "بنك الجزيرة",
        "مصرف الإنماء", "البنك السعودي الفرنسي", "البنك السعودي للاستثمار", "بنك الخليج الدولي", "stc bank", "D360 Bank",
    ];
    const decimal MinThreshold = 100;
    const decimal MaxThreshold = 100_000;
    public const int PayoutDelayDays = 2;
    const int SaudiOffsetHours = 3;
    const int StatementLineGroupSeconds = 10;

    static readonly LedgerKind[] HostKinds =
    [
        LedgerKind.HostEarning, LedgerKind.HostEarningReversal, LedgerKind.HostPenalty, LedgerKind.HostCompensation,
        LedgerKind.DamageCharge, LedgerKind.TransferOut, LedgerKind.HostGatewayFee,
    ];

    /// <summary>Saudi IBAN: SA + 22 digits, checked with the ISO 13616 mod-97 rule.</summary>
    public static string? NormalizeIban(string? raw)
    {
        var iban = new string((raw ?? "").Where(c => !char.IsWhiteSpace(c)).ToArray()).ToUpperInvariant();
        if (iban.Length != 24 || !iban.StartsWith("SA") || !iban[2..].All(char.IsAsciiDigit)) return null;
        var digits = string.Concat((iban[4..] + iban[..4]).Select(c => char.IsAsciiLetter(c) ? (c - 'A' + 10).ToString(CultureInfo.InvariantCulture) : c.ToString()));
        return BigInteger.Parse(digits, CultureInfo.InvariantCulture) % 97 == 1 ? iban : null;
    }

    public static string? MaskIban(string? iban) => iban is { Length: > 4 } ? "****" + iban[^4..] : null;
    static string? MaskReference(string? r) => r is { Length: > 4 } ? r[..4] + "****" : r;
    static (DateTime From, DateTime To) MonthUtc(DateOnly month) =>
        (DateTime.SpecifyKind(month.ToDateTime(TimeOnly.MinValue).AddHours(-SaudiOffsetHours), DateTimeKind.Utc),
         DateTime.SpecifyKind(month.AddMonths(1).ToDateTime(TimeOnly.MinValue).AddHours(-SaudiOffsetHours), DateTimeKind.Utc));
    static DateOnly ParseMonth(string? month) =>
        DateOnly.TryParseExact(month + "-01", "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var m) ? m : new DateOnly(Saudi.Today.Year, Saudi.Today.Month, 1);
    static DateOnly MonthOf(DateTime utc) { var local = utc.AddHours(SaudiOffsetHours); return new DateOnly(local.Year, local.Month, 1); }

    /// <summary>Paid bookings whose stay ended and that no payout has covered yet.</summary>
    public static IQueryable<Booking> Unsettled(AppDb db, Guid hostId) => db.Bookings.Where(b => b.Property!.HostId == hostId && b.PayoutTransferId == null
        && b.Status != BookingStatus.Cancelled && b.Status != BookingStatus.PendingPayment && db.Ledger.Any(l => l.BookingId == b.Id && l.Kind == LedgerKind.HostEarning));

    /// <summary>Whether the owner's chosen schedule says the balance should be sent now.</summary>
    public static bool PayoutDue(User u, decimal payable, DateTime? lastPayoutUtc) => payable > 0 && u.PayoutSchedule switch
    {
        PayoutSchedule.Threshold => payable >= (u.PayoutThreshold ?? MinThreshold),
        PayoutSchedule.Weekly => lastPayoutUtc == null || lastPayoutUtc <= DateTime.UtcNow.AddDays(-7),
        _ => true,
    };

    public const int RecentBankChangeDays = 7;

    /// <summary>Creates a pending owner payout to the owner's saved bank account. Returns an error code instead when it cannot.</summary>
    public static async Task<(Transfer? Transfer, string? Error)> CreatePayout(AppDb db, LedgerService ledger, User host, decimal amount, string? note, Guid actor)
    {
        if (amount <= 0) return (null, "invalid_amount");
        if (host.PayoutIban == null) return (null, "no_bank_account");
        var balance = await ledger.Balance(host.Id);
        var pending = await db.Transfers.Where(t => t.RecipientId == host.Id && (t.Status == TransferStatus.Pending || t.Status == TransferStatus.Processing || t.Status == TransferStatus.Approved)).SumAsync(t => (decimal?)t.Amount) ?? 0;
        if (amount > balance - pending) return (null, "exceeds_balance");
        var t = ledger.NewTransfer(host.Id, TransferKind.HostPayout, Math.Round(amount, 2), note ?? "", null, null, actor);
        (t.PayoutBankName, t.PayoutAccountName, t.PayoutIban) = (host.PayoutBankName, host.PayoutAccountName, host.PayoutIban);
        await db.SaveChangesAsync();
        await AttachBookings(db, t);
        return (t, null);
    }

    /// <summary>Links a new owner payout to the finished stays it settles, so the owner sees which bookings each transfer covers.</summary>
    public static async Task AttachBookings(AppDb db, Transfer t)
    {
        if (t.Kind != TransferKind.HostPayout) return;
        var lastDay = Saudi.Today.AddDays(-PayoutDelayDays);
        var ids = await Unsettled(db, t.RecipientId).Where(b => b.CheckOut <= lastDay).Select(b => b.Id).ToListAsync();
        await db.Bookings.Where(b => ids.Contains(b.Id)).ExecuteUpdateAsync(s => s.SetProperty(b => b.PayoutTransferId, t.Id));
    }

    public static void MapHostFinance(this WebApplication app)
    {
        // ---------- Finance team: an owner's statements and invoices, and payouts in bulk ----------
        var admin = app.MapGroup("/api/admin/finance").RequireAuthorization(pol => pol.RequireRole("Admin"));
        admin.MapGet("/hosts/{id:guid}/invoices", (Guid id, AppDb db) => InvoiceList(db, id));
        admin.MapGet("/hosts/{id:guid}/invoices/{month}", (Guid id, string month, AppDb db, PricingService pricing) => InvoiceDetail(db, pricing, id, month));
        admin.MapGet("/hosts/{id:guid}/statements", (Guid id, AppDb db) => StatementMonths(db, id));
        admin.MapGet("/hosts/{id:guid}/statements/{month}", (Guid id, string month, AppDb db, PricingService pricing) => StatementDetail(db, pricing, id, month));
        admin.MapPost("/payouts/batch", async (BatchPayoutReq r, ClaimsPrincipal p, AppDb db, LedgerService ledger, AuditService audit) =>
        {
            var created = new List<object>();
            var skipped = new List<object>();
            foreach (var item in r.Items.DistinctBy(i => i.HostId))
            {
                var host = await db.Users.FirstOrDefaultAsync(u => u.Id == item.HostId && u.Role == UserRole.Host);
                if (host == null) { skipped.Add(new { item.HostId, error = "not_found" }); continue; }
                var (t, error) = await CreatePayout(db, ledger, host, item.Amount, r.Note, p.UserId());
                if (t == null) { skipped.Add(new { item.HostId, host.FullName, error }); continue; }
                audit.Log("transfer.create", "transfer", t.Id, $"{t.Code}: {t.Amount:0.##} ر.س إلى {host.FullName} (دفعة جماعية)");
                await db.SaveChangesAsync();
                created.Add(new { t.Id, t.Code, host.FullName, t.Amount });
            }
            return Results.Ok(new { created, skipped });
        });

        var g = app.MapGroup("/api/host/finance").RequireAuthorization(pol => pol.RequireRole("Host"));

        g.MapGet("/overview", async (ClaimsPrincipal p, AppDb db, LedgerService ledger) =>
        {
            var u = await db.Users.FindAsync(p.UserId());
            return new { balance = await ledger.Balance(u!.Id), hasBank = u.PayoutIban != null, schedule = u.PayoutSchedule };
        });

        // ---------- Transfers ----------
        g.MapGet("/transfers", async (string? status, DateOnly? from, DateOnly? to, string? q, HttpContext http, int? page, int? pageSize, ClaimsPrincipal p, AppDb db, LedgerService ledger) =>
        {
            var uid = p.UserId();
            var u = (await db.Users.FindAsync(uid))!;
            var query = db.Transfers.Where(t => t.RecipientId == uid && t.Kind == TransferKind.HostPayout);
            if (status == "upcoming") query = query.Where(t => t.Status != TransferStatus.Paid);
            if (status == "done") query = query.Where(t => t.Status == TransferStatus.Paid);
            if (from is { } f) { var fu = MonthUtc(f).From.AddDays(f.Day - 1); query = query.Where(t => t.CreatedAt >= fu); }
            if (to is { } tt) { var tu = DateTime.SpecifyKind(tt.AddDays(1).ToDateTime(TimeOnly.MinValue).AddHours(-SaudiOffsetHours), DateTimeKind.Utc); query = query.Where(t => t.CreatedAt < tu); }
            if (!string.IsNullOrWhiteSpace(q)) { var code = q.Trim(); query = query.Where(t => db.Bookings.Any(b => b.PayoutTransferId == t.Id && b.Code.Contains(code)) || t.Code.Contains(code)); }
            var rows = await query.OrderByDescending(t => t.CreatedAt).Select(t => new
            {
                t.Id, t.Code, t.Amount, t.Status, t.CreatedAt, t.PaidAt, t.Reference, t.Note, t.PayoutIban,
                bookings = db.Bookings.Count(b => b.PayoutTransferId == t.Id),
            }).ToListAsync();

            var balance = await ledger.Balance(uid);
            var inFlight = rows.Where(r => r.Status is TransferStatus.Pending or TransferStatus.Processing or TransferStatus.Approved).Sum(r => r.Amount);
            var next = balance - inFlight;
            var lastPaid = rows.Where(r => r.Status == TransferStatus.Paid).Max(r => r.PaidAt);
            object? upcoming = null;
            if (next > 0 && status != "done" && string.IsNullOrWhiteSpace(q) && from == null && to == null)
            {
                var unsettled = await Unsettled(db, uid).OrderBy(b => b.CheckOut).Select(b => b.CheckOut).ToListAsync();
                DateOnly? expected = u.PayoutSchedule switch
                {
                    PayoutSchedule.Threshold => next >= (u.PayoutThreshold ?? MinThreshold) ? Saudi.Today : null,
                    PayoutSchedule.Weekly => Saudi.Today.AddDays(((int)DayOfWeek.Sunday - (int)Saudi.Today.DayOfWeek + 7) % 7 is var d && d == 0 ? 7 : d),
                    _ => unsettled.Count > 0 ? (unsettled[0].AddDays(PayoutDelayDays) is var e && e > Saudi.Today ? e : Saudi.Today) : Saudi.Today,
                };
                upcoming = new { amount = next, bookings = unsettled.Count, expected, schedule = u.PayoutSchedule, threshold = u.PayoutThreshold };
            }
            return new
            {
                iban = MaskIban(u.PayoutIban), upcoming, lastPaidAt = lastPaid,
                total = rows.Count,
                items = rows.PageList(http, page, pageSize).Select(r => new { r.Id, r.Code, r.Amount, r.Status, r.CreatedAt, r.PaidAt, reference = MaskReference(r.Reference), r.bookings, method = "bank", iban = MaskIban(r.PayoutIban) }),
            };
        });

        // Bookings settled by one payout, or "upcoming" for the stays waiting for the next one.
        g.MapGet("/transfers/{id}/bookings", async (string id, ClaimsPrincipal p, AppDb db) =>
        {
            var uid = p.UserId();
            IQueryable<Booking> q;
            if (id == "upcoming") q = Unsettled(db, uid);
            else if (Guid.TryParse(id, out var tid) && await db.Transfers.AnyAsync(t => t.Id == tid && t.RecipientId == uid)) q = db.Bookings.Where(b => b.PayoutTransferId == tid);
            else return Results.NotFound();
            return Results.Ok(await q.OrderBy(b => b.CheckIn).Select(b => new { b.Id, b.Code, property = b.Property!.Title, b.CheckIn, b.CheckOut, b.Subtotal, b.HostCommission, net = b.Subtotal - b.HostFundedDiscount - b.HostCommission }).ToListAsync());
        });

        // ---------- Commission tax invoices (one per month) ----------
        g.MapGet("/invoices", (ClaimsPrincipal p, AppDb db) => InvoiceList(db, p.UserId()));

        g.MapGet("/invoices/{month}", (string month, ClaimsPrincipal p, AppDb db, PricingService pricing) => InvoiceDetail(db, pricing, p.UserId(), month));

        // ---------- Monthly statements ----------
        g.MapGet("/statements", (ClaimsPrincipal p, AppDb db) => StatementMonths(db, p.UserId()));

        g.MapGet("/statements/{month}", (string month, ClaimsPrincipal p, AppDb db, PricingService pricing) => StatementDetail(db, pricing, p.UserId(), month));

        // ---------- How the owner gets paid ----------
        g.MapGet("/payout", async (ClaimsPrincipal p, AppDb db) =>
        {
            var u = (await db.Users.FindAsync(p.UserId()))!;
            return new
            {
                bank = u.PayoutIban == null ? null : new { bankName = u.PayoutBankName, accountName = u.PayoutAccountName, iban = u.PayoutIban },
                schedule = u.PayoutSchedule, threshold = u.PayoutThreshold, banks = SaudiBanks, minThreshold = MinThreshold, maxThreshold = MaxThreshold,
            };
        });

        g.MapPut("/payout/bank", async (PayoutBankReq r, ClaimsPrincipal p, AppDb db, AuditService audit, Notifier notify) =>
        {
            var iban = NormalizeIban(r.Iban);
            if (iban == null) return Results.BadRequest(new { error = "invalid_iban" });
            if (string.IsNullOrWhiteSpace(r.BankName) || string.IsNullOrWhiteSpace(r.AccountName)) return Results.BadRequest(new { error = "missing_fields" });
            var u = (await db.Users.FindAsync(p.UserId()))!;
            var changed = u.PayoutIban != null && u.PayoutIban != iban;
            if (u.PayoutIban != iban || u.PayoutAccountName != r.AccountName.Trim()) u.PayoutBankUpdatedAt = DateTime.UtcNow;
            (u.PayoutBankName, u.PayoutAccountName, u.PayoutIban) = (r.BankName.Trim(), r.AccountName.Trim(), iban);
            audit.Log("payout.bank", "User", u.Id, $"حساب الاستلام: {u.PayoutBankName} {MaskIban(iban)}");
            await db.SaveChangesAsync();
            // Changing where money goes is sensitive, so the owner is always told.
            if (changed) await notify.Send(u.Id, "تغيّر حساب استلام المبالغ", $"صارت حوالاتك تروح للحساب {MaskIban(iban)}. لو ما غيّرته أنت تواصل مع الدعم فورًا.", "warning", "/host/finance/payout");
            return Results.Ok();
        });

        g.MapDelete("/payout/bank", async (ClaimsPrincipal p, AppDb db, AuditService audit) =>
        {
            var u = (await db.Users.FindAsync(p.UserId()))!;
            if (await db.Transfers.AnyAsync(t => t.RecipientId == u.Id && (t.Status == TransferStatus.Pending || t.Status == TransferStatus.Processing || t.Status == TransferStatus.Approved)))
                return Results.BadRequest(new { error = "transfer_in_progress" });
            (u.PayoutBankName, u.PayoutAccountName, u.PayoutIban) = (null, null, null);
            audit.Log("payout.bank_removed", "User", u.Id, "حذف حساب الاستلام");
            await db.SaveChangesAsync();
            return Results.Ok();
        });

        g.MapPut("/payout/schedule", async (PayoutScheduleReq r, ClaimsPrincipal p, AppDb db) =>
        {
            if (!Enum.IsDefined(r.Schedule)) return Results.BadRequest(new { error = "invalid_schedule" });
            if (r.Schedule == PayoutSchedule.Threshold && r.Threshold is not (>= MinThreshold and <= MaxThreshold)) return Results.BadRequest(new { error = "invalid_threshold" });
            var u = (await db.Users.FindAsync(p.UserId()))!;
            u.PayoutSchedule = r.Schedule;
            u.PayoutThreshold = r.Schedule == PayoutSchedule.Threshold ? Math.Round(r.Threshold!.Value, 0) : null;
            await db.SaveChangesAsync();
            return Results.Ok();
        });
    }

    public static async Task<IResult> InvoiceList(AppDb db, Guid uid)
    {
        var rows = await db.Ledger.Where(l => l.UserId == uid && l.Kind == LedgerKind.HostCommission).Select(l => new { l.CreatedAt, l.Amount }).ToListAsync();
        return Results.Ok(rows.GroupBy(r => MonthOf(r.CreatedAt)).Where(x => x.Sum(r => r.Amount) != 0).OrderByDescending(x => x.Key)
            .Select(x => new { month = x.Key.ToString("yyyy-MM"), number = InvoiceNumber(x.Key, uid), issuedAt = x.Key.AddMonths(1).AddDays(-1), total = x.Sum(r => r.Amount) }));
    }

    public static async Task<IResult> InvoiceDetail(AppDb db, PricingService pricing, Guid uid, string month)
    {
        var m = ParseMonth(month);
        var (fromUtc, toUtc) = MonthUtc(m);
        var host = (await db.Users.FindAsync(uid))!;
        var lines = await db.Ledger.Where(l => l.UserId == uid && l.Kind == LedgerKind.HostCommission && l.CreatedAt >= fromUtc && l.CreatedAt < toUtc)
            .GroupBy(l => new { l.BookingId, code = l.Booking!.Code, title = l.Booking.Property!.Title })
            .Select(x => new { x.Key.code, x.Key.title, amount = x.Sum(l => l.Amount) }).ToListAsync();
        lines = lines.Where(l => l.amount != 0).OrderBy(l => l.code).ToList();
        if (lines.Count == 0) return Results.NotFound();
        var s = await db.Settings.Where(x => x.Key.StartsWith("seller.")).ToDictionaryAsync(x => x.Key, x => x.Value);
        var vatPercent = await pricing.Setting("vatPercent", 15);
        var total = lines.Sum(l => l.amount);
        var vat = Math.Round(total * vatPercent / (100 + vatPercent), 2);
        var issued = m.AddMonths(1).AddDays(-1);
        var sellerName = s.GetValueOrDefault("seller.name", "منصة ديار");
        var vatNo = s.GetValueOrDefault("seller.vatNumber", "");
        var qr = Zatca.Tlv(sellerName, vatNo, DateTime.SpecifyKind(issued.ToDateTime(new TimeOnly(20, 59)), DateTimeKind.Utc), total, vat);
        return Results.Ok(new
        {
            number = InvoiceNumber(m, uid), month = m.ToString("yyyy-MM"), issuedAt = issued,
            seller = new { name = sellerName, vatNumber = vatNo, address = s.GetValueOrDefault("seller.address", "") },
            buyer = new { host.FullName, host.Phone },
            lines = lines.Select(l => new { description = $"عمولة لحجز رقم {l.code} - {l.title}", l.amount }),
            total, vat, vatPercent, subtotal = total - vat, qrSvg = vatNo.Length == 15 ? Zatca.QrSvg(qr) : null,
        });
    }

    public static async Task<IResult> StatementMonths(AppDb db, Guid uid)
    {
        var dates = await db.Ledger.Where(l => l.UserId == uid && HostKinds.Contains(l.Kind)).Select(l => l.CreatedAt).ToListAsync();
        var current = new DateOnly(Saudi.Today.Year, Saudi.Today.Month, 1);
        return Results.Ok(dates.Select(MonthOf).Append(current).Distinct().OrderByDescending(x => x).Select(x => x.ToString("yyyy-MM")));
    }

    public static async Task<IResult> StatementDetail(AppDb db, PricingService pricing, Guid uid, string month)
    {
        var m = ParseMonth(month);
        var (fromUtc, toUtc) = MonthUtc(m);
        var vatPercent = await pricing.Setting("vatPercent", 15);
        var before = await db.Ledger.Where(l => l.UserId == uid && HostKinds.Contains(l.Kind) && l.CreatedAt < fromUtc).GroupBy(l => l.Kind).Select(x => new { x.Key, sum = x.Sum(l => l.Amount) }).ToListAsync();
        var opening = before.Sum(x => Ledger.Sign(x.Key) * x.sum);
        var entries = await db.Ledger.Where(l => l.UserId == uid && (HostKinds.Contains(l.Kind) || l.Kind == LedgerKind.HostCommission) && l.CreatedAt >= fromUtc && l.CreatedAt < toUtc)
            .OrderBy(l => l.CreatedAt).ThenBy(l => l.Id)
            .Select(l => new { l.Id, l.Kind, l.Amount, l.CreatedAt, l.BookingId, code = l.Booking!.Code, title = l.Booking.Property!.Title, transfer = l.TransferId, l.Description }).ToListAsync();
        var commissions = entries.Where(e => e.Kind == LedgerKind.HostCommission).ToList();
        var lines = new List<object>();
        var balance = opening;
        void Line(DateTime at, string text, decimal signed) { balance += signed; lines.Add(new { at, text, amount = signed, balance }); }
        foreach (var e in entries.Where(e => e.Kind != LedgerKind.HostCommission))
        {
            var booking = e.code != null ? $"رقم {e.code} - {e.title}" : "";
            switch (e.Kind)
            {
                case LedgerKind.HostEarning:
                    // Shown the way owners read it: what the guest paid for the stay, then the commission and its VAT.
                    var commission = commissions.Where(c => c.BookingId == e.BookingId && Math.Abs((c.CreatedAt - e.CreatedAt).TotalSeconds) <= StatementLineGroupSeconds).Sum(c => c.Amount);
                    if (commission > 0)
                    {
                        var vat = Math.Round(commission * vatPercent / (100 + vatPercent), 2);
                        Line(e.CreatedAt, $"إضافة مبلغ مدفوع لحجز (مؤكد) {booking}", e.Amount + commission);
                        Line(e.CreatedAt, $"خصم عمولة لحجز (مؤكد) {booking}", -(commission - vat));
                        Line(e.CreatedAt, $"خصم ضريبة القيمة المضافة لحجز (مؤكد) {booking}", -vat);
                    }
                    else Line(e.CreatedAt, $"إضافة مستحق حجز {booking}", e.Amount);
                    break;
                case LedgerKind.HostEarningReversal: Line(e.CreatedAt, $"خصم مستحق (ملغي) لحجز {booking}", -e.Amount); break;
                case LedgerKind.HostPenalty: Line(e.CreatedAt, $"خصم غرامة لحجز {booking}", -e.Amount); break;
                case LedgerKind.HostCompensation: Line(e.CreatedAt, $"إضافة تعويض أضرار لحجز {booking}", e.Amount); break;
                case LedgerKind.DamageCharge: Line(e.CreatedAt, $"خصم تعويض لحجز {booking}", -e.Amount); break;
                case LedgerKind.HostGatewayFee: Line(e.CreatedAt, $"خصم رسوم الدفع لحجز {booking}", -e.Amount); break;
                case LedgerKind.TransferOut: Line(e.CreatedAt, e.Description.Replace("تحويل", "حوالة مالية"), -e.Amount); break;
            }
        }
        return Results.Ok(new { month = m.ToString("yyyy-MM"), from = m, to = m.AddMonths(1).AddDays(-1), opening, closing = balance, lines });
    }

    static string InvoiceNumber(DateOnly month, Guid host) => $"INV-{month:yyyyMM}-{host.ToString("N")[..6].ToUpperInvariant()}";
}
