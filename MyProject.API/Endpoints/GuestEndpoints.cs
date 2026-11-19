using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using MyProject.API.Data;
using MyProject.API.Services;

namespace MyProject.API.Endpoints;

public record CreateBookingReq(Guid PropertyId, DateOnly CheckIn, DateOnly CheckOut, int Guests, PaymentMethod PaymentMethod, string? Notes, string? CouponCode = null);
public record ChangeDatesReq(DateOnly CheckIn, DateOnly CheckOut);
public record ExtendReq(int Nights);
public record ReviewReq(int Overall, int Accuracy, int Cleanliness, int Facilities, int HostScore, string Comment, List<string>? Photos = null);
public record TicketReq(string Subject, string Message);
public record MessageReq(Guid To, Guid? PropertyId, string Body);
public record CancelReq(string? Reason);

public static class GuestEndpoints
{
    public static object BookingView(Booking b) => new
    {
        b.Id, b.Code, b.CheckIn, b.CheckOut, b.Nights, b.Guests, b.NightPrice, b.Subtotal, b.ServiceFee, b.Vat, b.Deposit,
        b.ExtraFees, b.Total, b.Refund, b.PaymentMethod, b.Status, b.Notes, b.CreatedAt, b.HostCommission,
        b.CancelledBy, b.CancellationReason, b.CancelledAt, b.CancellationPenalty, b.CancellationCompensation, b.CancellationRuleApplied, b.DepositReleased,
        property = b.Property == null ? null : new
        {
            b.Property.Id, b.Property.Code, b.Property.Title, b.Property.Address, b.Property.CheckInTime, b.Property.CheckOutTime,
            b.Property.FreeCancellation, b.Property.CancellationPolicy, b.Property.Lat, b.Property.Lng,
            image = b.Property.Images.OrderBy(i => i.Order).Select(i => i.Url).FirstOrDefault(),
            city = b.Property.City == null ? null : new Name(b.Property.City.NameAr, b.Property.City.NameEn),
            host = b.Property.Host == null ? null : new { b.Property.Host.Id, b.Property.Host.FullName, b.Property.Host.Phone },
        },
        guest = b.Guest == null ? null : new { b.Guest.Id, b.Guest.FullName, b.Guest.Phone, b.Guest.AvatarUrl },
    };

    public static IQueryable<Booking> WithDetails(this IQueryable<Booking> q) =>
        q.Include(b => b.Property).ThenInclude(p => p!.Images)
         .Include(b => b.Property).ThenInclude(p => p!.City)
         .Include(b => b.Property).ThenInclude(p => p!.Host)
         .Include(b => b.Guest).AsSplitQuery();

    /// <summary>Messages holding contact details are never shown, including ones sent before the current rules existed.</summary>
    static bool Hidden(Message m) => m.MaskedAt != null || ContactFilter.Check(m.Body) != null;

    public static void MapGuest(this WebApplication app)
    {
        var g = app.MapGroup("/api").RequireAuthorization();

        g.MapGet("/favorites", async (ClaimsPrincipal p, AppDb db) =>
            await db.Favorites.Where(f => f.UserId == p.UserId()).OrderByDescending(f => f.CreatedAt).Select(f => f.Property!).Select(Map.Card).ToListAsync());

        g.MapPost("/favorites/{id:guid}", async (Guid id, ClaimsPrincipal p, AppDb db) =>
        {
            var uid = p.UserId();
            var f = await db.Favorites.FindAsync(uid, id);
            if (f != null) db.Favorites.Remove(f); else db.Favorites.Add(new Favorite { UserId = uid, PropertyId = id });
            await db.SaveChangesAsync();
            return new { isFavorite = f == null };
        });

        g.MapPost("/bookings", async (CreateBookingReq req, ClaimsPrincipal p, HttpContext http, AppDb db, PricingService pricing, CancellationService cancellation, PaymentService payments, CouponService coupons, Microsoft.Extensions.Options.IOptions<PaymentOptions> paymentOptions) =>
        {
            // Bank transfer stays in the enum only so older bookings keep their recorded payment method.
            if (req.PaymentMethod == PaymentMethod.BankTransfer) return Results.BadRequest(new { error = "payment_method_unavailable" });
            if (!payments.IsAvailable(req.PaymentMethod)) return Results.BadRequest(new { error = "payment_method_unavailable" });
            await payments.ExpireStale();
            var user = (await db.Users.FindAsync(p.UserId()))!;
            if (await BookingOps.Flag(db, "requireVerifiedGuestToBook") && user.VerificationStatus != VerificationStatus.Verified)
                return Results.Json(new { error = "verification_required" }, statusCode: 403);
            var prop = await db.Properties.FindAsync(req.PropertyId);
            if (prop == null || prop.Status != PropertyStatus.Approved) return Results.NotFound();
            if (req.CheckOut <= req.CheckIn || req.CheckIn < DateOnly.FromDateTime(DateTime.UtcNow)) return Results.BadRequest(new { error = "invalid_dates" });
            if (req.Guests > prop.Capacity) return Results.BadRequest(new { error = "over_capacity" });
            if (!await pricing.IsAvailable(prop.Id, req.CheckIn, req.CheckOut)) return Results.Conflict(new { error = "not_available" });

            var q = await pricing.QuoteAsync(prop, req.CheckIn, req.CheckOut);
            var (coupon, discount, couponError) = await coupons.Evaluate(req.CouponCode, user.Id, prop.Id, q.Subtotal);
            if (couponError != null) return Results.BadRequest(new { error = couponError });
            var (fee, vat, total) = coupon == null ? (q.ServiceFee, q.Vat, q.Total) : await GrowthEndpoints.PriceWithCoupon(db, pricing, q, discount, coupon.FundedBy);
            var hostFunded = coupon?.FundedBy == CouponFunding.Host ? discount : 0;
            var commissionPct = await pricing.Setting("hostCommissionPercent", 0);
            // The dates are held while the guest pays. PaymentService confirms the booking and writes the ledger once money is verified.
            var b = new Booking
            {
                Code = $"BK{DateTime.UtcNow:yyMMdd}{Random.Shared.Next(100000, 999999)}", PropertyId = prop.Id, GuestId = user.Id,
                CheckIn = req.CheckIn, CheckOut = req.CheckOut, Guests = req.Guests, NightPrice = q.NightPrice, Subtotal = q.Subtotal,
                ServiceFee = fee, Vat = vat, Deposit = q.Deposit, Total = total, PaymentMethod = req.PaymentMethod,
                Notes = req.Notes, Status = BookingStatus.PendingPayment,
                // Commission is on the stay price; a host-funded coupon lowers that base, a platform-funded one does not.
                HostCommission = Math.Round((q.Subtotal - hostFunded) * commissionPct / 100m, 2), CommissionPercent = commissionPct,
                Discount = discount, HostFundedDiscount = hostFunded, CouponCode = coupon?.Code,
                CancellationPolicyId = (await cancellation.PolicyFor(prop))?.Id,
            };
            db.Bookings.Add(b);
            await db.SaveChangesAsync();
            if (coupon != null && !await coupons.Reserve(coupon, user.Id, b.Id, discount))
            {
                db.Bookings.Remove(b);
                await db.SaveChangesAsync();
                return Results.BadRequest(new { error = "coupon_used_up" });
            }
            await db.SaveChangesAsync();
            var started = await payments.Start(b, prop, user, PaymentEndpoints.BaseUrl(http, paymentOptions));
            if (!started.Ok) return Results.Json(new { error = started.Error }, statusCode: started.Error is "email_required" or "tabby_rejected" ? 422 : 502);
            return Results.Ok(new { b.Id, b.Code, paymentId = started.Payment!.Id, redirectUrl = started.Payment.RedirectUrl });
        });

        g.MapGet("/bookings", async (ClaimsPrincipal p, AppDb db) =>
            (await db.Bookings.Where(b => b.GuestId == p.UserId()).WithDetails().OrderByDescending(b => b.CheckIn).ToListAsync()).Select(BookingView));

        g.MapGet("/bookings/{id:guid}", async (Guid id, ClaimsPrincipal p, AppDb db) =>
            await db.Bookings.WithDetails().FirstOrDefaultAsync(b => b.Id == id && (b.GuestId == p.UserId() || b.Property!.HostId == p.UserId()))
                is { } b ? Results.Ok(BookingView(b)) : Results.NotFound());

        // Refund amounts come from the unit's admin-defined cancellation policy (CancellationService).
        g.MapGet("/bookings/{id:guid}/cancel-preview", async (Guid id, ClaimsPrincipal p, AppDb db, CancellationService cancellation) =>
        {
            var uid = p.UserId();
            var b = await db.Bookings.Include(x => x.Property).FirstOrDefaultAsync(x => x.Id == id && (x.GuestId == uid || x.Property!.HostId == uid));
            if (b == null) return Results.NotFound();
            if (b.Status is not (BookingStatus.Confirmed or BookingStatus.PendingPayment)) return Results.BadRequest(new { error = "cannot_cancel" });
            return Results.Ok(await cancellation.Compute(b, b.Property!, b.GuestId == uid ? CancelledBy.Guest : CancelledBy.Host, DateTime.UtcNow));
        });

        g.MapPost("/bookings/{id:guid}/cancel", async (Guid id, CancelReq? req, ClaimsPrincipal p, AppDb db, CancellationService cancellation, LedgerService ledger, Notifier notify, PaymentService payments) =>
        {
            var b = await db.Bookings.Include(x => x.Property).FirstOrDefaultAsync(x => x.Id == id && x.GuestId == p.UserId());
            if (b == null) return Results.NotFound();
            return await BookingOps.Cancel(b, CancelledBy.Guest, p.UserId(), req?.Reason, db, cancellation, ledger, notify, payments);
        });

        g.MapPost("/bookings/{id:guid}/change-dates", async (Guid id, ChangeDatesReq req, ClaimsPrincipal p, AppDb db, PricingService pricing, Notifier notify, LedgerService ledger, PaymentService payments) =>
        {
            if (payments.CollectsRealMoney) return Results.Conflict(new { error = "change_needs_support" });
            var b = await db.Bookings.Include(x => x.Property).FirstOrDefaultAsync(x => x.Id == id && x.GuestId == p.UserId());
            if (b == null) return Results.NotFound();
            if (b.Status != BookingStatus.Confirmed) return Results.BadRequest(new { error = "cannot_change" });
            if (!await pricing.IsAvailable(b.PropertyId, req.CheckIn, req.CheckOut, b.Id)) return Results.Conflict(new { error = "not_available" });
            var changeFee = await pricing.Setting("changeFee", 50);
            var q = await pricing.QuoteAsync(b.Property!, req.CheckIn, req.CheckOut);
            var (oldTotal, oldFee, oldVat, oldExtra, oldEarning) = (b.Total, b.ServiceFee, b.Vat, b.ExtraFees, b.Subtotal - b.HostCommission);
            var commissionPct = b.Subtotal == 0 ? 0 : b.HostCommission / b.Subtotal;
            b.CheckIn = req.CheckIn; b.CheckOut = req.CheckOut; b.Subtotal = q.Subtotal; b.ServiceFee = q.ServiceFee; b.Vat = q.Vat;
            b.ExtraFees += changeFee; b.Total = q.Subtotal + q.ServiceFee + q.Vat + b.Deposit + b.ExtraFees;
            b.HostCommission = Math.Round(q.Subtotal * commissionPct, 2);
            ledger.OnAmountsChanged(b, b.Property!.HostId, oldTotal, oldFee, oldVat, oldExtra, oldEarning, "تعديل موعد");
            await db.SaveChangesAsync();
            await notify.Send(b.GuestId, "تعدّل موعد حجزك", $"موعد حجزك {b.Code} الجديد: {b.CheckIn} → {b.CheckOut}", "booking", "/bookings");
            await notify.Send(b.Property!.HostId, "تغيّر موعد حجز", $"الحجز {b.Code} صار {b.CheckIn} → {b.CheckOut}", "booking", "/host/bookings");
            return Results.Ok(new { b.Total, changeFee });
        });

        g.MapPost("/bookings/{id:guid}/extend", async (Guid id, ExtendReq req, ClaimsPrincipal p, AppDb db, PricingService pricing, Notifier notify, LedgerService ledger, PaymentService payments) =>
        {
            if (payments.CollectsRealMoney) return Results.Conflict(new { error = "change_needs_support" });
            var b = await db.Bookings.Include(x => x.Property).FirstOrDefaultAsync(x => x.Id == id && x.GuestId == p.UserId());
            if (b == null) return Results.NotFound();
            if (b.Status is not (BookingStatus.Confirmed or BookingStatus.CheckedIn) || req.Nights < 1) return Results.BadRequest(new { error = "cannot_extend" });
            var newOut = b.CheckOut.AddDays(req.Nights);
            if (!await pricing.IsAvailable(b.PropertyId, b.CheckOut, newOut)) return Results.Conflict(new { error = "not_available" });
            // Extension is paid with the original payment method; the deposit is not charged again.
            var q = await pricing.QuoteAsync(b.Property!, b.CheckOut, newOut);
            var (oldTotal, oldFee, oldVat, oldExtra, oldEarning) = (b.Total, b.ServiceFee, b.Vat, b.ExtraFees, b.Subtotal - b.HostCommission);
            b.HostCommission += Math.Round(q.Subtotal * await pricing.Setting("hostCommissionPercent", 0) / 100m, 2);
            b.CheckOut = newOut; b.Subtotal += q.Subtotal; b.ServiceFee += q.ServiceFee; b.Vat += q.Vat;
            b.Total += q.Subtotal + q.ServiceFee + q.Vat;
            ledger.OnAmountsChanged(b, b.Property!.HostId, oldTotal, oldFee, oldVat, oldExtra, oldEarning, "تمديد");
            await db.SaveChangesAsync();
            await notify.Send(b.Property!.HostId, "تمدّد حجز", $"الحجز {b.Code} تمدّد لين {b.CheckOut}", "booking", "/host/bookings");
            return Results.Ok(new { b.CheckOut, b.Total });
        });

        g.MapPost("/bookings/{id:guid}/review", async (Guid id, ReviewReq req, ClaimsPrincipal p, AppDb db) =>
        {
            var b = await db.Bookings.FirstOrDefaultAsync(x => x.Id == id && x.GuestId == p.UserId());
            if (b == null) return Results.NotFound();
            if (b.Status is not (BookingStatus.Completed or BookingStatus.CheckedIn)) return Results.BadRequest(new { error = "not_completed" });
            if (await db.Reviews.AnyAsync(r => r.BookingId == id)) return Results.Conflict(new { error = "already_reviewed" });
            int clamp(int v) => Math.Clamp(v, 1, 10);
            db.Reviews.Add(new Review
            {
                BookingId = id, PropertyId = b.PropertyId, GuestId = b.GuestId, Overall = clamp(req.Overall), Accuracy = clamp(req.Accuracy),
                Cleanliness = clamp(req.Cleanliness), Facilities = clamp(req.Facilities), HostScore = clamp(req.HostScore), Comment = req.Comment,
                // Only photos uploaded through our own storage, at most 6.
                Photos = (req.Photos ?? []).Where(u => u.StartsWith("/uploads/") || u.StartsWith("https://res.cloudinary.com/")).Take(6).ToList(),
            });
            await db.SaveChangesAsync();
            var prop = (await db.Properties.FindAsync(b.PropertyId))!;
            prop.ReviewsCount = await db.Reviews.CountAsync(r => r.PropertyId == prop.Id && !r.IsHidden);
            prop.Rating = Math.Round(await db.Reviews.Where(r => r.PropertyId == prop.Id && !r.IsHidden).AverageAsync(r => (double?)r.Overall) ?? 0, 1);
            await db.SaveChangesAsync();
            return Results.Ok();
        });

        g.MapGet("/recommended", async (ClaimsPrincipal p, AppDb db) => await PublicEndpoints.Recommend(db, p.UserId(), 12));

        // Support tickets moved to SupportEndpoints.

        // Conversations, one per other person, with the unit they were about (from the latest message that named one).
        g.MapGet("/messages", async (ClaimsPrincipal p, AppDb db) =>
        {
            var uid = p.UserId();
            var msgs = await db.Messages.Where(m => m.SenderId == uid || m.ReceiverId == uid)
                .Include(m => m.Sender).Include(m => m.Receiver).OrderByDescending(m => m.CreatedAt).Take(1000).ToListAsync();
            var propIds = msgs.Where(m => m.PropertyId != null).Select(m => m.PropertyId!.Value).Distinct().ToList();
            var props = await db.Properties.Where(x => propIds.Contains(x.Id))
                .Select(x => new { x.Id, x.Title, x.Code, image = x.Images.OrderBy(i => i.Order).Select(i => i.Url).FirstOrDefault() }).ToDictionaryAsync(x => x.Id);
            return msgs.GroupBy(m => m.SenderId == uid ? m.ReceiverId : m.SenderId).Select(g =>
            {
                var other = g.First().SenderId == uid ? g.First().Receiver! : g.First().Sender!;
                var pid = g.FirstOrDefault(m => m.PropertyId != null)?.PropertyId;
                return new
                {
                    user = new { other.Id, other.FullName, other.AvatarUrl, other.Role },
                    property = pid != null && props.TryGetValue(pid.Value, out var pr) ? pr : null,
                    last = Hidden(g.First()) ? "" : g.First().Body, lastMasked = Hidden(g.First()), lastMine = g.First().SenderId == uid, at = g.First().CreatedAt,
                    unread = g.Count(m => m.ReceiverId == uid && !m.IsRead),
                    messages = g.OrderBy(m => m.CreatedAt).Select(m => new { m.Id, Body = Hidden(m) ? "" : m.Body, masked = Hidden(m), m.CreatedAt, mine = m.SenderId == uid, m.IsRead }),
                };
            });
        });

        g.MapGet("/messages/status", async (ClaimsPrincipal p, ChatGuard chat) => await chat.Status(p.UserId()));

        g.MapPost("/messages", async (MessageReq req, ClaimsPrincipal p, AppDb db, ChatGuard chat, Microsoft.AspNetCore.SignalR.IHubContext<Hubs.NotificationHub> hub) =>
        {
            var uid = p.UserId();
            var body = (req.Body ?? "").Trim();
            if (body.Length == 0) return Results.BadRequest(new { error = "message_required" });
            if (body.Length > 1500) return Results.BadRequest(new { error = "message_too_long" });
            if (req.To == uid || !await db.Users.AnyAsync(u => u.Id == req.To && u.IsActive && u.DeletedAt == null)) return Results.BadRequest(new { error = "invalid_recipient" });
            var status = await chat.Status(uid);
            if (status.Blocked) return Results.Json(new { error = "chat_restricted", status.Restricted, status.Until }, statusCode: 403);
            // Contact details stay off the chat so bookings and payments go through the platform (checked here, not only in the app).
            if (await chat.Inspect(uid, req.To, body) is { } blocked)
                return Results.Json(new { error = "contact_info_blocked", kind = blocked.Kind, split = blocked.Split, action = blocked.Action, strikes = blocked.Strikes, until = blocked.Until }, statusCode: 422);
            var m = new Message { SenderId = uid, ReceiverId = req.To, PropertyId = req.PropertyId, Body = body };
            db.Messages.Add(m);
            await db.SaveChangesAsync();
            await Microsoft.AspNetCore.SignalR.ClientProxyExtensions.SendAsync(hub.Clients.Group(req.To.ToString()), "message", new { m.Id, m.Body, from = m.SenderId, m.CreatedAt });
            return Results.Ok(new { m.Id, m.CreatedAt });
        });

        g.MapPost("/messages/{userId:guid}/read", async (Guid userId, ClaimsPrincipal p, AppDb db) =>
        {
            var uid = p.UserId();
            await db.Messages.Where(m => m.SenderId == userId && m.ReceiverId == uid && !m.IsRead).ExecuteUpdateAsync(s => s.SetProperty(m => m.IsRead, true));
            return Results.Ok();
        });
    }
}
