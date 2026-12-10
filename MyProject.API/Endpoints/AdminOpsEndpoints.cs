using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using MyProject.API.Data;
using MyProject.API.Services;

namespace MyProject.API.Endpoints;

public record AdminCancelReq(CancelledBy By, string Reason);
public record RuleReq(CancelledBy CancelledBy, int MinHoursBeforeCheckIn, decimal RefundPercent, decimal PenaltyPercent, decimal CompensationPercent);
public record PolicyReq(string NameAr, string NameEn, string Description, bool IsActive, bool IsDefault, bool RefundServiceFee, List<RuleReq> Rules,
    int? DeadlineHour = null, bool GuestCanCancel = true, int Recommendation = 0, int SortOrder = 0);
public record SimulateReq(int PolicyId, CancelledBy By, int HoursBefore, decimal Subtotal, decimal ServiceFee, decimal Vat, decimal Deposit);
public record TransferReq(Guid RecipientId, TransferKind Kind, decimal Amount, string? Note);
public record TransferStatusReq(TransferStatus Status, string? Reference, string? Note);
public record ModerateReq(string Action, string Reason);
public record PropertyDecisionReq(PropertyStatus Status, string? Reason);

public static class AdminOpsEndpoints
{
    static readonly BookingStatus[] Live = [BookingStatus.Confirmed, BookingStatus.CheckedIn];

    public static void MapAdminOps(this WebApplication app)
    {
        var g = app.MapGroup("/api/admin").RequireAuthorization(pol => pol.RequireRole("Admin"));

        // ================= Dashboard =================
        g.MapGet("/dashboard", async (AppDb db) =>
        {
            var today = DateOnly.FromDateTime(DateTime.UtcNow);
            var monthStart = new DateTime(DateTime.UtcNow.Year, DateTime.UtcNow.Month, 1, 0, 0, 0, DateTimeKind.Utc);
            var since = new DateOnly(today.Year, today.Month, 1).AddMonths(-11);
            var users = db.Users.Where(u => u.DeletedAt == null);
            var ledgerSums = await db.Ledger.GroupBy(l => l.Kind).Select(x => new { kind = x.Key, sum = x.Sum(l => l.Amount) }).ToListAsync();
            decimal L(LedgerKind k) => ledgerSums.FirstOrDefault(x => x.kind == k)?.sum ?? 0;
            var monthly = await db.Bookings.Where(b => b.Status != BookingStatus.Cancelled && b.CheckIn >= since)
                .GroupBy(b => new { b.CheckIn.Year, b.CheckIn.Month })
                .Select(x => new { x.Key.Year, x.Key.Month, gmv = x.Sum(b => b.Subtotal), fees = x.Sum(b => b.ServiceFee + b.HostCommission), count = x.Count() }).ToListAsync();
            var cancelledMonthly = await db.Bookings.Where(b => b.Status == BookingStatus.Cancelled && b.CheckIn >= since)
                .GroupBy(b => new { b.CheckIn.Year, b.CheckIn.Month }).Select(x => new { x.Key.Year, x.Key.Month, count = x.Count() }).ToListAsync();

            var pendingProps = await db.Properties.CountAsync(p => p.Status == PropertyStatus.Pending);
            var pendingVer = await db.Verifications.CountAsync(v => v.Status == ReviewDecision.Pending);
            var openTickets = await db.Tickets.CountAsync(t => t.Status == TicketStatus.Open || t.Status == TicketStatus.InProgress);
            var urgentTickets = await db.Tickets.CountAsync(t => (t.Status == TicketStatus.Open || t.Status == TicketStatus.InProgress) && (t.Priority == TicketPriority.Urgent || t.Priority == TicketPriority.High));
            var openClaims = await db.Claims.CountAsync(c => c.Status == ClaimStatus.UnderReview);
            var pendingTransfers = await db.Transfers.Where(t => t.Status == TransferStatus.Pending || t.Status == TransferStatus.Processing)
                .GroupBy(_ => 1).Select(x => new { count = x.Count(), amount = x.Sum(t => t.Amount) }).FirstOrDefaultAsync();
            var lowReviews = await db.Reviews.CountAsync(r => !r.IsHidden && r.Overall <= 4 && r.CreatedAt >= DateTime.UtcNow.AddDays(-30));
            var policies = await db.CancellationPolicies.CountAsync(p => p.IsActive);

            var alerts = new List<object>();
            void Alert(int n, string level, string ar, string en, string link) { if (n > 0) alerts.Add(new { count = n, level, ar, en, link }); }
            Alert(urgentTickets, "danger", "طلبات دعم عاجلة أو عالية الأولوية", "Urgent / high-priority tickets", "/admin/tickets?priority=Urgent");
            Alert(openClaims, "warning", "طلبات تعويض بانتظار القرار", "Compensation claims awaiting a decision", "/admin/claims");
            Alert(pendingProps, "warning", "وحدات بانتظار المراجعة", "Listings awaiting review", "/admin/properties");
            Alert(pendingVer, "warning", "طلبات توثيق هوية", "ID verifications to review", "/admin/verifications");
            Alert(pendingTransfers?.count ?? 0, "info", "تحويلات مالية معلقة", "Pending transfers", "/admin/finance?tab=transfers");
            Alert(lowReviews, "info", "تقييمات منخفضة خلال 30 يوماً", "Low ratings in the last 30 days", "/admin/reviews?maxScore=4");
            if (policies == 0) alerts.Add(new { count = 0, level = "danger", ar = "لا توجد سياسة إلغاء مفعّلة: الإلغاء يطبق القواعد الاحتياطية", en = "No active cancellation policy: fallback rules apply", link = "/admin/policies" });

            return new
            {
                users = new
                {
                    guests = await users.CountAsync(u => u.Role == UserRole.Guest),
                    hosts = await users.CountAsync(u => u.Role == UserRole.Host),
                    providers = await users.CountAsync(u => u.Role == UserRole.Provider),
                    admins = await users.CountAsync(u => u.Role == UserRole.Admin),
                    newThisMonth = await users.CountAsync(u => u.CreatedAt >= monthStart),
                    verified = await users.CountAsync(u => u.VerificationStatus == VerificationStatus.Verified),
                    disabled = await users.CountAsync(u => !u.IsActive),
                    activeHosts = await users.CountAsync(u => u.Role == UserRole.Host && db.Properties.Any(p => p.HostId == u.Id && p.Status == PropertyStatus.Approved)),
                },
                bookings = new
                {
                    active = await db.Bookings.CountAsync(b => Live.Contains(b.Status) && b.CheckIn <= today && b.CheckOut >= today),
                    upcoming = await db.Bookings.CountAsync(b => b.Status == BookingStatus.Confirmed && b.CheckIn > today),
                    completed = await db.Bookings.CountAsync(b => b.Status == BookingStatus.Completed),
                    cancelled = await db.Bookings.CountAsync(b => b.Status == BookingStatus.Cancelled),
                    cancelledThisMonth = await db.Bookings.CountAsync(b => b.Status == BookingStatus.Cancelled && b.CancelledAt >= monthStart),
                    cancelledByGuest = await db.Bookings.CountAsync(b => b.CancelledBy == CancelledBy.Guest),
                    cancelledByHost = await db.Bookings.CountAsync(b => b.CancelledBy == CancelledBy.Host),
                },
                finance = new
                {
                    collected = L(LedgerKind.GuestPayment),
                    platformRevenue = L(LedgerKind.PlatformFee) + L(LedgerKind.HostCommission) + L(LedgerKind.PlatformPenaltyIncome),
                    vat = L(LedgerKind.Vat),
                    paidOut = L(LedgerKind.TransferOut),
                    pendingTransfers = pendingTransfers?.amount ?? 0,
                    pendingTransfersCount = pendingTransfers?.count ?? 0,
                },
                queues = new { pendingProps, pendingVer, openTickets, urgentTickets, openClaims, lowReviews, hiddenReviews = await db.Reviews.CountAsync(r => r.IsHidden) },
                properties = await db.Properties.GroupBy(p => p.Status).Select(x => new { status = x.Key, count = x.Count() }).ToListAsync(),
                alerts,
                monthly = Enumerable.Range(0, 12).Select(i => since.AddMonths(i)).Select(d =>
                {
                    var m = monthly.FirstOrDefault(x => x.Year == d.Year && x.Month == d.Month);
                    return new { month = $"{d.Year}-{d.Month:00}", gmv = m?.gmv ?? 0, fees = m?.fees ?? 0, count = m?.count ?? 0, cancelled = cancelledMonthly.FirstOrDefault(x => x.Year == d.Year && x.Month == d.Month)?.count ?? 0 };
                }),
                byCity = await db.Cities.Select(c => new { name = c.NameAr, nameEn = c.NameEn, count = db.Bookings.Count(b => b.Property!.CityId == c.Id && b.Status != BookingStatus.Cancelled) }).ToListAsync(),
                latest = (await db.Bookings.WithDetails().OrderByDescending(b => b.CreatedAt).Take(8).ToListAsync()).Select(GuestEndpoints.BookingView),
            };
        });

        // ================= Bookings =================
        g.MapGet("/bookings", async (BookingStatus? status, CancelledBy? cancelledBy, string? q, string? guest, string? host, string? property, Guid? userId,
            DateOnly? from, DateOnly? to, int? page, int? pageSize, AppDb db) =>
        {
            var b = db.Bookings.AsQueryable();
            if (status is { } s) b = b.Where(x => x.Status == s);
            if (cancelledBy is { } c) b = b.Where(x => x.CancelledBy == c);
            if (userId is { } u) b = b.Where(x => x.GuestId == u || x.Property!.HostId == u);
            if (from is { } f) b = b.Where(x => x.CheckOut >= f);
            if (to is { } t) b = b.Where(x => x.CheckIn <= t);
            if (!string.IsNullOrWhiteSpace(q)) b = b.Where(x => x.Code.Contains(q.ToUpper()));
            if (!string.IsNullOrWhiteSpace(guest)) b = b.Where(x => EF.Functions.ILike(x.Guest!.FullName, $"%{guest}%") || x.Guest.Phone.Contains(guest));
            if (!string.IsNullOrWhiteSpace(host)) b = b.Where(x => EF.Functions.ILike(x.Property!.Host!.FullName, $"%{host}%") || x.Property.Host.Phone.Contains(host));
            if (!string.IsNullOrWhiteSpace(property)) b = b.Where(x => EF.Functions.ILike(x.Property!.Title, $"%{property}%") || x.Property.Code.Contains(property.ToUpper()));
            var total = await b.CountAsync();
            var size = Math.Clamp(pageSize ?? 20, 1, 100); var pg = Math.Max(1, page ?? 1);
            var items = (await b.WithDetails().OrderByDescending(x => x.CreatedAt).Skip((pg - 1) * size).Take(size).ToListAsync()).Select(GuestEndpoints.BookingView);
            var counts = await db.Bookings.GroupBy(x => x.Status).Select(x => new { status = x.Key, count = x.Count() }).ToListAsync();
            return new { result = new { items, total, page = pg, pageSize = size }, counts };
        });

        g.MapGet("/bookings/{id:guid}", async (Guid id, AppDb db, CancellationService cancellation) =>
        {
            var b = await db.Bookings.WithDetails().FirstOrDefaultAsync(x => x.Id == id);
            if (b == null) return Results.NotFound();
            var policy = await cancellation.PolicyFor(b.Property!);
            var now = DateTime.UtcNow;
            object? preview = null;
            if (b.Status is BookingStatus.Confirmed or BookingStatus.PendingPayment)
                preview = new
                {
                    guest = await cancellation.Compute(b, b.Property!, CancelledBy.Guest, now),
                    host = await cancellation.Compute(b, b.Property!, CancelledBy.Host, now),
                    platform = await cancellation.Compute(b, b.Property!, CancelledBy.Platform, now),
                };
            var cancelledByName = b.CancelledById == null ? null : await db.Users.Where(u => u.Id == b.CancelledById).Select(u => u.FullName).FirstOrDefaultAsync();
            return Results.Ok(new
            {
                booking = GuestEndpoints.BookingView(b), cancelledByName,
                policy = policy == null ? null : new { policy.Id, policy.NameAr, policy.NameEn },
                preview,
                depositRelease = await BookingOps.CanReleaseDeposit(b, db),
                claimDeadline = CancellationService.LocalToUtc(b.CheckOut, b.Property!.CheckOutTime).AddHours(ClaimEndpoints.HostClaimWindowHours),
                ledger = await db.Ledger.Where(l => l.BookingId == id).OrderBy(l => l.CreatedAt).ThenBy(l => l.Id)
                    .Select(l => new { l.Id, l.Kind, l.Amount, l.Description, l.CreatedAt, user = l.User == null ? null : l.User.FullName }).ToListAsync(),
                transfers = await db.Transfers.Where(t => t.BookingId == id).Select(t => new { t.Id, t.Code, t.Kind, t.Amount, t.Status, t.Reference, recipient = t.Recipient!.FullName }).ToListAsync(),
                claims = await db.Claims.Where(c => c.BookingId == id).Select(c => new { c.Id, c.Code, c.ClaimantRole, c.Status, c.AmountRequested, c.AmountApproved }).ToListAsync(),
                tickets = await db.Tickets.Where(t => t.BookingId == id).Select(t => new { t.Id, t.Subject, t.Status }).ToListAsync(),
                review = await db.Reviews.Where(r => r.BookingId == id).Select(r => new { r.Id, r.Overall, r.Comment, r.IsHidden }).FirstOrDefaultAsync(),
                history = await db.AuditLogs.Where(a => a.EntityType == "booking" && a.EntityId == id.ToString()).OrderByDescending(a => a.CreatedAt)
                    .Select(a => new { a.Action, a.ActorName, a.Summary, a.CreatedAt }).ToListAsync(),
            });
        });

        g.MapPost("/bookings/{id:guid}/cancel", async (Guid id, AdminCancelReq r, ClaimsPrincipal p, AppDb db, CancellationService c, LedgerService ledger, Notifier notify, AuditService audit, PaymentService payments) =>
        {
            var b = await db.Bookings.Include(x => x.Property).FirstOrDefaultAsync(x => x.Id == id);
            if (b == null) return Results.NotFound();
            if (string.IsNullOrWhiteSpace(r.Reason)) return Results.BadRequest(new { error = "reason_required" });
            audit.Log("booking.cancel", "booking", id, $"إلغاء من الإدارة (المسؤول: {r.By}) — {r.Reason}");
            return await BookingOps.Cancel(b, r.By, p.UserId(), r.Reason, db, c, ledger, notify, payments);
        });

        g.MapPost("/bookings/{id:guid}/release-deposit", async (Guid id, ClaimsPrincipal p, AppDb db, LedgerService ledger, AuditService audit, Notifier notify) =>
        {
            var b = await db.Bookings.Include(x => x.Property).FirstOrDefaultAsync(x => x.Id == id);
            if (b == null) return Results.NotFound();
            if (await BookingOps.CanReleaseDeposit(b, db) is { } err) return Results.BadRequest(new { error = err });
            var actor = p.UserId();
            ledger.OnDepositReleased(b, actor);
            b.DepositReleased = true;
            await db.SaveChangesAsync();
            // Approved damage claims were charged to the guest: only the remainder is sent back.
            var balance = await ledger.Balance(b.GuestId);
            var pending = await db.Transfers.Where(t => t.RecipientId == b.GuestId && (t.Status == TransferStatus.Pending || t.Status == TransferStatus.Processing)).SumAsync(t => (decimal?)t.Amount) ?? 0;
            var send = Math.Min(b.Deposit, balance - pending);
            if (send > 0) ledger.NewTransfer(b.GuestId, TransferKind.GuestRefund, send, $"إرجاع تأمين {b.Code}", b.Id, null, actor);
            audit.Log("booking.release_deposit", "booking", id, $"إفراج عن التأمين {b.Deposit:0.##}، تحويل {Math.Max(0, send):0.##}");
            await db.SaveChangesAsync();
            await notify.Send(b.GuestId, "تم الإفراج عن تأمينك", $"{b.Code}: سنحوّل لك {Math.Max(0, send):0.##} ر.س", "booking", "/bookings");
            return Results.Ok(new { transfer = Math.Max(0, send) });
        });

        // ================= Cancellation policies =================
        g.MapGet("/policies", async (AppDb db) => await db.CancellationPolicies.Include(x => x.Rules).OrderBy(x => x.SortOrder).ThenBy(x => x.NameAr)
            .Select(x => new
            {
                x.Id, x.NameAr, x.NameEn, x.Description, x.IsActive, x.IsDefault, x.RefundServiceFee, x.DeadlineHour, x.GuestCanCancel, x.Recommendation, x.SortOrder,
                rules = x.Rules.OrderBy(r => r.CancelledBy).ThenByDescending(r => r.MinHoursBeforeCheckIn).ToList(),
                properties = db.Properties.Count(p => p.CancellationPolicyId == x.Id),
            }).ToListAsync());

        async Task<IResult> SavePolicy(int? id, PolicyReq r, AppDb db, AuditService audit)
        {
            if (string.IsNullOrWhiteSpace(r.NameAr)) return Results.BadRequest(new { error = "name_required" });
            if (r.Rules.Any(x => x.MinHoursBeforeCheckIn < 0 || x.RefundPercent is < 0 or > 100 || x.PenaltyPercent is < 0 or > 100 || x.CompensationPercent is < 0 or > 100))
                return Results.BadRequest(new { error = "invalid_rule" });
            if (r.Rules.GroupBy(x => new { x.CancelledBy, x.MinHoursBeforeCheckIn }).Any(x => x.Count() > 1)) return Results.BadRequest(new { error = "duplicate_rule" });
            if (r.Rules.Any(x => x.CancelledBy == CancelledBy.Platform)) return Results.BadRequest(new { error = "invalid_rule" });
            var policy = id == null ? new CancellationPolicy() : await db.CancellationPolicies.Include(x => x.Rules).FirstOrDefaultAsync(x => x.Id == id);
            if (policy == null) return Results.NotFound();
            if (r.IsDefault) await db.CancellationPolicies.Where(x => x.Id != (id ?? 0)).ExecuteUpdateAsync(s => s.SetProperty(x => x.IsDefault, false));
            policy.NameAr = r.NameAr.Trim(); policy.NameEn = r.NameEn?.Trim() ?? ""; policy.Description = r.Description ?? "";
            policy.IsActive = r.IsActive; policy.IsDefault = r.IsDefault && r.IsActive; policy.RefundServiceFee = r.RefundServiceFee;
            if (r.DeadlineHour is < 0 or > 23) return Results.BadRequest(new { error = "invalid_rule" });
            policy.DeadlineHour = r.DeadlineHour; policy.GuestCanCancel = r.GuestCanCancel; policy.Recommendation = Math.Clamp(r.Recommendation, -1, 1); policy.SortOrder = r.SortOrder;
            db.CancellationRules.RemoveRange(policy.Rules);
            policy.Rules = r.Rules.Select(x => new CancellationRule
            {
                CancelledBy = x.CancelledBy, MinHoursBeforeCheckIn = x.MinHoursBeforeCheckIn, RefundPercent = x.RefundPercent,
                PenaltyPercent = x.CancelledBy == CancelledBy.Host ? x.PenaltyPercent : 0,
                // Guest cancellations: the non-refunded share already stays with the host, so no separate compensation.
                CompensationPercent = x.CancelledBy == CancelledBy.Host ? x.CompensationPercent : 0,
            }).ToList();
            if (id == null) db.CancellationPolicies.Add(policy);
            await db.SaveChangesAsync();
            audit.Log(id == null ? "policy.create" : "policy.update", "policy", policy.Id, policy.NameAr, r);
            await db.SaveChangesAsync();
            return Results.Ok(new { policy.Id });
        }
        g.MapPost("/policies", (PolicyReq r, AppDb db, AuditService audit) => SavePolicy(null, r, db, audit));
        g.MapPut("/policies/{id:int}", (int id, PolicyReq r, AppDb db, AuditService audit) => SavePolicy(id, r, db, audit));
        g.MapDelete("/policies/{id:int}", async (int id, AppDb db, AuditService audit) =>
        {
            if (await db.Properties.AnyAsync(p => p.CancellationPolicyId == id) || await db.Bookings.AnyAsync(b => b.CancellationPolicyId == id))
                return Results.Conflict(new { error = "in_use" });
            var policy = await db.CancellationPolicies.FindAsync(id);
            if (policy == null) return Results.NotFound();
            audit.Log("policy.delete", "policy", id, policy.NameAr);
            db.CancellationPolicies.Remove(policy);
            await db.SaveChangesAsync();
            return Results.Ok();
        });
        g.MapPost("/policies/simulate", async (SimulateReq r, CancellationService c) =>
        {
            var checkIn = DateTime.UtcNow.AddDays(30);
            var p = new Property { CancellationPolicyId = r.PolicyId, CheckInTime = "16:00" };
            var b = new Booking { CheckIn = DateOnly.FromDateTime(checkIn.AddHours(3)), Subtotal = r.Subtotal, ServiceFee = r.ServiceFee, Vat = r.Vat, Deposit = r.Deposit };
            b.Total = b.Subtotal + b.ServiceFee + b.Vat + b.Deposit;
            var checkInUtc = CancellationService.LocalToUtc(b.CheckIn, p.CheckInTime);
            return await c.Compute(b, p, r.By, checkInUtc.AddHours(-r.HoursBefore));
        });

        // ================= Finance =================
        g.MapGet("/finance/summary", async (DateTime? from, DateTime? to, AppDb db) =>
        {
            var l = db.Ledger.AsQueryable();
            if (from is { } f) l = l.Where(x => x.CreatedAt >= f.ToUniversalTime());
            if (to is { } t) l = l.Where(x => x.CreatedAt < t.ToUniversalTime().AddDays(1));
            var sums = await l.GroupBy(x => x.Kind).Select(x => new { kind = x.Key, sum = x.Sum(e => e.Amount), count = x.Count() }).ToListAsync();
            decimal S(LedgerKind k) => sums.FirstOrDefault(x => x.kind == k)?.sum ?? 0;
            var transfers = await db.Transfers.GroupBy(x => new { x.Kind, x.Status }).Select(x => new { x.Key.Kind, x.Key.Status, amount = x.Sum(e => e.Amount), count = x.Count() }).ToListAsync();
            var depositsHeld = await db.Bookings.Where(b => !b.DepositReleased && b.Status != BookingStatus.Cancelled && b.Deposit > 0).SumAsync(b => (decimal?)b.Deposit) ?? 0;
            return new
            {
                guestPayments = S(LedgerKind.GuestPayment),
                platformFees = S(LedgerKind.PlatformFee),
                hostCommission = S(LedgerKind.HostCommission),
                penaltyIncome = S(LedgerKind.PlatformPenaltyIncome),
                platformRevenue = S(LedgerKind.PlatformFee) + S(LedgerKind.HostCommission) + S(LedgerKind.PlatformPenaltyIncome),
                vat = S(LedgerKind.Vat),
                hostEarnings = S(LedgerKind.HostEarning) - S(LedgerKind.HostEarningReversal) - S(LedgerKind.HostPenalty) + S(LedgerKind.HostCompensation),
                refunds = S(LedgerKind.GuestRefund),
                compensations = S(LedgerKind.GuestCompensation) + S(LedgerKind.HostCompensation),
                depositsHeld,
                paidOut = S(LedgerKind.TransferOut),
                transfers,
                byKind = sums,
            };
        });

        g.MapGet("/finance/ledger", async (LedgerKind? kind, Guid? userId, string? q, DateTime? from, DateTime? to, int? page, int? pageSize, AppDb db) =>
        {
            var l = db.Ledger.AsQueryable();
            if (kind is { } k) l = l.Where(x => x.Kind == k);
            if (userId is { } u) l = l.Where(x => x.UserId == u);
            if (from is { } f) l = l.Where(x => x.CreatedAt >= f.ToUniversalTime());
            if (to is { } t) l = l.Where(x => x.CreatedAt < t.ToUniversalTime().AddDays(1));
            if (!string.IsNullOrWhiteSpace(q)) l = l.Where(x => EF.Functions.ILike(x.Description, $"%{q}%") || (x.User != null && EF.Functions.ILike(x.User.FullName, $"%{q}%")));
            return await l.OrderByDescending(x => x.CreatedAt).ThenByDescending(x => x.Id).Select(x => new
            {
                x.Id, x.Kind, x.Amount, x.Description, x.CreatedAt, x.BookingId, x.ClaimId, x.TransferId,
                user = x.User == null ? null : new { x.User.Id, x.User.FullName, x.User.Role }, booking = x.Booking == null ? null : x.Booking.Code,
            }).Page(page, pageSize);
        });

        // Per-party balances: earned (credits), deductions, paid out, what is left, and what is safe to pay now.
        g.MapGet("/finance/accounts", async (UserRole role, string? q, AppDb db) =>
        {
            var today = Saudi.Today;
            var users = db.Users.Where(u => u.Role == role || db.Ledger.Any(l => l.UserId == u.Id && (role == UserRole.Host
                ? l.Kind == LedgerKind.HostEarning : l.Kind == LedgerKind.GuestPayment)));
            if (!string.IsNullOrWhiteSpace(q)) users = users.Where(u => EF.Functions.ILike(u.FullName, $"%{q}%") || u.Phone.Contains(q));
            var ids = await users.Select(u => u.Id).ToListAsync();
            var hostKinds = new[] { LedgerKind.HostEarning, LedgerKind.HostEarningReversal, LedgerKind.HostPenalty, LedgerKind.HostCompensation, LedgerKind.HostGatewayFee, LedgerKind.TransferOut };
            var guestKinds = new[] { LedgerKind.GuestPayment, LedgerKind.GuestRefund, LedgerKind.GuestCompensation, LedgerKind.DepositRefund, LedgerKind.DamageCharge, LedgerKind.TransferOut };
            var kinds = role == UserRole.Host ? hostKinds : guestKinds;
            var sums = await db.Ledger.Where(l => l.UserId != null && ids.Contains(l.UserId.Value) && kinds.Contains(l.Kind))
                .GroupBy(l => new { l.UserId, l.Kind }).Select(x => new { x.Key.UserId, x.Key.Kind, sum = x.Sum(e => e.Amount) }).ToListAsync();
            // Earnings stay on hold until PayoutDelayDays after check-out (claims/refund window): future stays, stays in progress and just-finished ones.
            var releaseBefore = today.AddDays(-HostFinanceEndpoints.PayoutDelayDays);
            var upcoming = role != UserRole.Host ? [] : await db.Ledger
                .Where(l => l.Kind == LedgerKind.HostEarning && l.UserId != null && ids.Contains(l.UserId.Value)
                    && l.Booking!.Status != BookingStatus.Cancelled && l.Booking.PayoutTransferId == null && l.Booking.CheckOut > releaseBefore)
                .GroupBy(l => l.UserId).Select(x => new { UserId = x.Key, sum = x.Sum(e => e.Amount) }).ToListAsync();
            var pending = await db.Transfers.Where(t => ids.Contains(t.RecipientId) && (t.Status == TransferStatus.Pending || t.Status == TransferStatus.Processing))
                .GroupBy(t => t.RecipientId).Select(x => new { id = x.Key, sum = x.Sum(e => e.Amount) }).ToListAsync();
            var people = await db.Users.Where(u => ids.Contains(u.Id)).ToListAsync();
            var lastPayouts = await db.Transfers.Where(t => ids.Contains(t.RecipientId) && t.Kind == TransferKind.HostPayout && t.Status == TransferStatus.Paid)
                .GroupBy(t => t.RecipientId).Select(x => new { id = x.Key, at = x.Max(t => t.PaidAt) }).ToListAsync();
            return people.Select(u =>
            {
                decimal S(LedgerKind k) => sums.FirstOrDefault(x => x.UserId == u.Id && x.Kind == k)?.sum ?? 0;
                var credits = kinds.Where(k => Ledger.Sign(k) > 0).Sum(S);
                var debits = kinds.Where(k => Ledger.Sign(k) < 0 && k != LedgerKind.TransferOut).Sum(S);
                var paid = S(LedgerKind.TransferOut);
                var balance = credits - debits - paid;
                var up = upcoming.FirstOrDefault(x => x.UserId == u.Id)?.sum ?? 0;
                var pend = pending.FirstOrDefault(x => x.id == u.Id)?.sum ?? 0;
                var payable = Math.Max(0, balance - up - pend);
                return new
                {
                    u.Id, u.FullName, u.Phone, u.Role,
                    paidIn = S(LedgerKind.GuestPayment), credits, debits, paid, balance, upcoming = up, pendingTransfers = pend, payable,
                    bank = u.PayoutIban == null ? null : new { u.PayoutBankName, u.PayoutAccountName, u.PayoutIban },
                    u.PayoutBankUpdatedAt, bankChangedRecently = u.PayoutBankUpdatedAt > DateTime.UtcNow.AddDays(-HostFinanceEndpoints.RecentBankChangeDays),
                    payoutSchedule = u.PayoutSchedule, u.PayoutThreshold,
                    payoutDue = role == UserRole.Host && HostFinanceEndpoints.PayoutDue(u, payable, lastPayouts.FirstOrDefault(x => x.id == u.Id)?.at),
                };
            }).Where(x => x.credits != 0 || x.debits != 0 || x.paid != 0 || x.paidIn != 0).OrderByDescending(x => x.payable).ThenByDescending(x => x.balance).ToList();
        });

        g.MapGet("/finance/transfers", async (TransferStatus? status, TransferKind? kind, Guid? userId, int? page, int? pageSize, AppDb db) =>
        {
            var t = db.Transfers.AsQueryable();
            if (status is { } s) t = t.Where(x => x.Status == s);
            if (kind is { } k) t = t.Where(x => x.Kind == k);
            if (userId is { } u) t = t.Where(x => x.RecipientId == u);
            return await t.OrderBy(x => x.Status == TransferStatus.Paid || x.Status == TransferStatus.Cancelled).ThenByDescending(x => x.CreatedAt).Select(x => new
            {
                x.Id, x.Code, x.Kind, x.Amount, x.Status, x.Reference, x.Note, x.CreatedAt, x.PaidAt, x.BookingId, x.ClaimId, x.PayoutBankName, x.PayoutAccountName, x.PayoutIban,
                recipient = new { x.Recipient!.Id, x.Recipient.FullName, x.Recipient.Phone, x.Recipient.Role },
            }).Page(page, pageSize);
        });

        g.MapPost("/finance/transfers", async (TransferReq r, ClaimsPrincipal p, AppDb db, LedgerService ledger, AuditService audit) =>
        {
            if (r.Amount <= 0) return Results.BadRequest(new { error = "invalid_amount" });
            var u = await db.Users.FindAsync(r.RecipientId);
            if (u == null) return Results.NotFound();
            if (r.Kind == TransferKind.HostPayout)
            {
                var (payout, error) = await HostFinanceEndpoints.CreatePayout(db, ledger, u, r.Amount, r.Note, p.UserId());
                if (payout == null) return Results.BadRequest(new { error });
                audit.Log("transfer.create", "transfer", payout.Id, $"{payout.Code}: {payout.Amount:0.##} ر.س إلى {u.FullName}");
                await db.SaveChangesAsync();
                return Results.Ok(new { payout.Id, payout.Code });
            }
            var balance = await ledger.Balance(u.Id);
            var pending = await db.Transfers.Where(t => t.RecipientId == u.Id && (t.Status == TransferStatus.Pending || t.Status == TransferStatus.Processing)).SumAsync(t => (decimal?)t.Amount) ?? 0;
            if (r.Amount > balance - pending) return Results.BadRequest(new { error = "exceeds_balance", available = balance - pending });
            var t = ledger.NewTransfer(u.Id, r.Kind, Math.Round(r.Amount, 2), r.Note ?? "", null, null, p.UserId());
            audit.Log("transfer.create", "transfer", t.Id, $"{t.Code}: {t.Amount:0.##} ر.س إلى {u.FullName}");
            await db.SaveChangesAsync();
            return Results.Ok(new { t.Id, t.Code });
        });

        g.MapPost("/finance/transfers/{id:guid}/status", async (Guid id, TransferStatusReq r, ClaimsPrincipal p, AppDb db, LedgerService ledger, AuditService audit, Notifier notify) =>
        {
            var t = await db.Transfers.FindAsync(id);
            if (t == null) return Results.NotFound();
            var ok = (t.Status, r.Status) switch
            {
                (TransferStatus.Pending, TransferStatus.Processing or TransferStatus.Paid or TransferStatus.Failed or TransferStatus.Cancelled) => true,
                (TransferStatus.Processing, TransferStatus.Paid or TransferStatus.Failed) => true,
                (TransferStatus.Failed, TransferStatus.Pending or TransferStatus.Cancelled) => true,
                _ => false,
            };
            if (!ok) return Results.BadRequest(new { error = "invalid_transition" });
            if (r.Status == TransferStatus.Paid && string.IsNullOrWhiteSpace(r.Reference)) return Results.BadRequest(new { error = "reference_required" });
            if (r.Status is TransferStatus.Failed or TransferStatus.Cancelled && string.IsNullOrWhiteSpace(r.Note)) return Results.BadRequest(new { error = "reason_required" });
            audit.Log("transfer.status", "transfer", id, $"{t.Code}: {t.Status} → {r.Status}" + (r.Reference is { Length: > 0 } rf ? $" (مرجع {rf})" : "") + (r.Note is { Length: > 0 } n ? $" — {n}" : ""));
            t.Status = r.Status;
            if (!string.IsNullOrWhiteSpace(r.Reference)) t.Reference = r.Reference.Trim();
            if (!string.IsNullOrWhiteSpace(r.Note)) t.Note = string.IsNullOrWhiteSpace(t.Note) ? r.Note : $"{t.Note} | {r.Note}";
            if (r.Status == TransferStatus.Paid) { t.PaidAt = DateTime.UtcNow; ledger.OnTransferPaid(t, p.UserId()); }
            await db.SaveChangesAsync();
            if (r.Status == TransferStatus.Paid) await notify.Send(t.RecipientId, "تم تحويل مبلغ إليك", $"{t.Amount:0.##} ر.س · مرجع {t.Reference}", "payment");
            return Results.Ok();
        });

        // ================= Property review =================
        g.MapGet("/properties/{id:guid}/review", async (Guid id, AppDb db, PrivateFiles files, PricingService pricing, CancellationService cancellation) =>
        {
            var x = await db.Properties.Include(p => p.Images).Include(p => p.Documents).Include(p => p.Host).Include(p => p.City).Include(p => p.District)
                .Include(p => p.Type).Include(p => p.Lookups).AsSplitQuery().FirstOrDefaultAsync(p => p.Id == id);
            if (x == null) return Results.NotFound();
            var minImages = (int)await pricing.Setting("minPropertyImages", 1);
            var needPermit = await BookingOps.Flag(db, "requirePropertyPermit");
            var docFiles = await files.Views(x.Documents.Select(d => d.FileId));
            var policy = await cancellation.PolicyFor(x);
            return Results.Ok(new
            {
                x.Id, x.Code, x.Title, x.Description, x.Address, x.Lat, x.Lng, x.Area, x.Rooms, x.MasterRooms, x.SingleBeds, x.DoubleBeds, x.Bathrooms, x.Pools,
                x.Capacity, x.PricePerNight, x.DiscountPercent, x.Deposit, x.CheckInTime, x.CheckOutTime, x.VideoUrl, x.Status, x.PermitNumber,
                x.ReviewReason, x.ReviewedAt, x.SubmittedAt, x.CreatedAt, x.CancellationPolicy,
                city = x.City!.NameAr, district = x.District!.NameAr, type = x.Type!.NameAr,
                lookups = x.Lookups.Select(l => l.NameAr),
                images = x.Images.OrderBy(i => i.Order).Select(i => i.Url),
                documents = x.Documents.Select(d => new { d.Id, d.Kind, d.Note, d.CreatedAt, file = docFiles.FirstOrDefault(f => f.Id == d.FileId) }),
                policy = policy == null ? null : new { policy.Id, policy.NameAr },
                host = new
                {
                    x.Host!.Id, x.Host.FullName, x.Host.Phone, x.Host.Email, x.Host.VerificationStatus, x.Host.CreatedAt,
                    properties = await db.Properties.CountAsync(p => p.HostId == x.HostId),
                    approved = await db.Properties.CountAsync(p => p.HostId == x.HostId && p.Status == PropertyStatus.Approved),
                },
                checks = new
                {
                    images = x.Images.Count, minImages, imagesOk = x.Images.Count >= minImages,
                    permitRequired = needPermit, permitOk = !needPermit || x.Documents.Any(d => d.Kind == PropertyDocumentKind.Permit),
                    permitNumber = !string.IsNullOrWhiteSpace(x.PermitNumber),
                },
                history = await db.AuditLogs.Where(a => a.EntityType == "property" && a.EntityId == id.ToString()).OrderByDescending(a => a.CreatedAt)
                    .Select(a => new { a.Action, a.ActorName, a.Summary, a.CreatedAt }).ToListAsync(),
            });
        });

        g.MapPost("/properties/{id:guid}/status", async (Guid id, PropertyDecisionReq r, ClaimsPrincipal p, AppDb db, AuditService audit, Notifier notify, PricingService pricing) =>
        {
            var x = await db.Properties.Include(q => q.Images).Include(q => q.Documents).FirstOrDefaultAsync(q => q.Id == id);
            if (x == null) return Results.NotFound();
            if (r.Status is PropertyStatus.Rejected or PropertyStatus.Hidden && string.IsNullOrWhiteSpace(r.Reason)) return Results.BadRequest(new { error = "reason_required" });
            if (r.Status == PropertyStatus.Approved)
            {
                if (x.Images.Count < (int)await pricing.Setting("minPropertyImages", 1)) return Results.BadRequest(new { error = "not_enough_images" });
                if (await BookingOps.Flag(db, "requirePropertyPermit") && !x.Documents.Any(d => d.Kind == PropertyDocumentKind.Permit))
                    return Results.BadRequest(new { error = "permit_required" });
            }
            var before = x.Status;
            audit.Log($"property.{r.Status.ToString().ToLowerInvariant()}", "property", id, $"{x.Status} → {r.Status}" + (r.Reason is { Length: > 0 } rs ? $": {rs}" : ""));
            x.Status = r.Status; x.HiddenByHost = false; x.ReviewReason = r.Reason?.Trim(); x.ReviewedAt = DateTime.UtcNow; x.ReviewedById = p.UserId();
            await db.SaveChangesAsync();
            var msg = r.Status switch
            {
                PropertyStatus.Approved when before == PropertyStatus.Hidden => ("أعادت الإدارة تفعيل وحدتك ✅", $"{x.Title} تظهر للضيوف وتستقبل الحجوزات من جديد."),
                PropertyStatus.Approved => ("تم قبول وحدتك ✅", $"{x.Title} تظهر الآن للزوار"),
                PropertyStatus.Rejected => ("لم تُقبل الوحدة", $"{x.Title} — السبب: {r.Reason}. عدّل البيانات وأعد إرسالها."),
                PropertyStatus.Hidden => ("أوقفت الإدارة وحدتك ⛔", $"{x.Title} لم تعد تظهر للضيوف ولا تستقبل حجوزات جديدة. السبب: {r.Reason}"),
                _ => ("تم تحديث حالة وحدتك", x.Title),
            };
            await notify.Send(x.HostId, msg.Item1, msg.Item2, "property", "/host/properties");
            return Results.Ok();
        });

        // ================= Reviews moderation =================
        g.MapGet("/reviews", async (string? kind, bool? hidden, int? maxScore, string? q, int? page, int? pageSize, AppDb db) =>
        {
            if (kind == "guest")
            {
                var r = db.GuestRatings.AsQueryable();
                if (hidden is { } h) r = r.Where(x => x.IsHidden == h);
                if (maxScore is { } m) r = r.Where(x => x.Score <= Math.Max(1, m / 2));
                if (!string.IsNullOrWhiteSpace(q)) r = r.Where(x => EF.Functions.ILike(x.Comment, $"%{q}%") || EF.Functions.ILike(x.Guest!.FullName, $"%{q}%") || EF.Functions.ILike(x.Host!.FullName, $"%{q}%"));
                return await r.OrderByDescending(x => x.CreatedAt).Select(x => new
                {
                    x.Id, kind = "guest", score = x.Score, scale = 5, x.Comment, x.IsHidden, x.ModerationReason, x.ModeratedAt, x.CreatedAt,
                    author = new { x.Host!.Id, x.Host.FullName }, subject = new { x.Guest!.Id, x.Guest.FullName }, target = (string?)null,
                    booking = db.Bookings.Where(b => b.Id == x.BookingId).Select(b => b.Code).FirstOrDefault(),
                }).Page(page, pageSize);
            }
            var pr = db.Reviews.AsQueryable();
            if (hidden is { } hh) pr = pr.Where(x => x.IsHidden == hh);
            if (maxScore is { } mm) pr = pr.Where(x => x.Overall <= mm);
            if (!string.IsNullOrWhiteSpace(q)) pr = pr.Where(x => EF.Functions.ILike(x.Comment, $"%{q}%") || EF.Functions.ILike(x.Guest!.FullName, $"%{q}%"));
            return await pr.OrderByDescending(x => x.CreatedAt).Select(x => new
            {
                x.Id, kind = "property", score = x.Overall, scale = 10, x.Comment, x.IsHidden, x.ModerationReason, x.ModeratedAt, x.CreatedAt,
                author = new { x.Guest!.Id, x.Guest.FullName },
                subject = db.Properties.Where(p => p.Id == x.PropertyId).Select(p => new { p.Host!.Id, p.Host.FullName }).FirstOrDefault(),
                target = db.Properties.Where(p => p.Id == x.PropertyId).Select(p => p.Title).FirstOrDefault(),
                booking = db.Bookings.Where(b => b.Id == x.BookingId).Select(b => b.Code).FirstOrDefault(),
                x.HostReply,
            }).Page(page, pageSize);
        });

        g.MapPost("/reviews/{kind}/{id:int}/moderate", async (string kind, int id, ModerateReq r, ClaimsPrincipal p, AppDb db, AuditService audit) =>
        {
            if (string.IsNullOrWhiteSpace(r.Reason)) return Results.BadRequest(new { error = "reason_required" });
            if (r.Action is not ("hide" or "show" or "delete")) return Results.BadRequest(new { error = "invalid_action" });
            var actor = p.UserId();
            if (kind == "guest")
            {
                var g2 = await db.GuestRatings.FindAsync(id);
                if (g2 == null) return Results.NotFound();
                audit.Log($"review.{r.Action}", "guest_rating", id, r.Reason, new { g2.Score, g2.Comment, g2.HostId, g2.GuestId });
                if (r.Action == "delete") db.GuestRatings.Remove(g2);
                else { g2.IsHidden = r.Action == "hide"; g2.ModerationReason = r.Reason; g2.ModeratedById = actor; g2.ModeratedAt = DateTime.UtcNow; }
                await db.SaveChangesAsync();
                return Results.Ok();
            }
            var rv = await db.Reviews.FindAsync(id);
            if (rv == null) return Results.NotFound();
            audit.Log($"review.{r.Action}", "review", id, r.Reason, new { rv.Overall, rv.Comment, rv.GuestId, rv.PropertyId });
            if (r.Action == "delete") db.Reviews.Remove(rv);
            else { rv.IsHidden = r.Action == "hide"; rv.ModerationReason = r.Reason; rv.ModeratedById = actor; rv.ModeratedAt = DateTime.UtcNow; }
            await db.SaveChangesAsync();
            // Hidden or deleted reviews no longer count towards the unit's rating.
            var prop = (await db.Properties.FindAsync(rv.PropertyId))!;
            var visible = db.Reviews.Where(x => x.PropertyId == prop.Id && !x.IsHidden);
            prop.ReviewsCount = await visible.CountAsync();
            prop.Rating = Math.Round(await visible.AverageAsync(x => (double?)x.Overall) ?? 0, 1);
            await db.SaveChangesAsync();
            return Results.Ok();
        });

        // ================= Audit log =================
        g.MapGet("/audit", async (string? entityType, string? entityId, string? action, string? q, int? page, int? pageSize, AppDb db) =>
        {
            var a = db.AuditLogs.AsQueryable();
            if (!string.IsNullOrWhiteSpace(entityType)) a = a.Where(x => x.EntityType == entityType);
            if (!string.IsNullOrWhiteSpace(entityId)) a = a.Where(x => x.EntityId == entityId);
            if (!string.IsNullOrWhiteSpace(action)) a = a.Where(x => x.Action.StartsWith(action));
            if (!string.IsNullOrWhiteSpace(q)) a = a.Where(x => EF.Functions.ILike(x.ActorName, $"%{q}%") || (x.Summary != null && EF.Functions.ILike(x.Summary, $"%{q}%")));
            return await a.OrderByDescending(x => x.CreatedAt).ThenByDescending(x => x.Id)
                .Select(x => new { x.Id, x.ActorId, x.ActorName, x.Action, x.EntityType, x.EntityId, x.Summary, x.Ip, x.CreatedAt }).Page(page, pageSize);
        });
    }
}
