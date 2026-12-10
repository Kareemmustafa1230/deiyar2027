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
    public static object BookingView(Booking b) => BookingView(b, null);

    /// <param name="guestCanCancel">False when the unit's policy is strict (no guest cancel or date change); null when not computed.</param>
    /// <param name="firstStay">Host lists only: true when this is the guest's first (non-cancelled) booking with this host.</param>
    public static object BookingView(Booking b, bool? guestCanCancel, bool? firstStay = null) => new
    {
        firstStay,
        b.Id, b.Code, b.CheckIn, b.CheckOut, b.Nights, b.Guests, b.NightPrice, b.Subtotal, b.ServiceFee, b.Vat, b.Deposit,
        b.ExtraFees, b.Total, b.Refund, b.PaymentMethod, b.Status, b.Notes, b.CreatedAt, b.HostCommission, guestCanCancel,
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

        g.MapGet("/favorites", async (int? page, int? pageSize, HttpContext http, ClaimsPrincipal p, AppDb db) =>
            await (await db.Favorites.Where(f => f.UserId == p.UserId()).OrderByDescending(f => f.CreatedAt).Page(http, page, pageSize))
                .Select(f => f.Property!).Select(Map.Card).ToListAsync());

        g.MapPost("/favorites/{id:guid}", async (Guid id, ClaimsPrincipal p, AppDb db) =>
        {
            var uid = p.UserId();
            var f = await db.Favorites.FindAsync(uid, id);
            if (f != null) db.Favorites.Remove(f); else db.Favorites.Add(new Favorite { UserId = uid, PropertyId = id });
            await db.SaveChangesAsync();
            return new { isFavorite = f == null };
        });

        g.MapPost("/bookings", async (CreateBookingReq req, ClaimsPrincipal p, HttpContext http, AppDb db, PricingService pricing, CancellationService cancellation, PaymentService payments, CouponService coupons, Microsoft.Extensions.Options.IOptions<PaymentOptions> paymentOptions, Notifier notify) =>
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
            if (req.CheckOut <= req.CheckIn || req.CheckIn < Saudi.Today) return Results.BadRequest(new { error = "invalid_dates" });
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
            // The host sees the attempt at once (in the app and as a push), before the guest finishes paying.
            await notify.Send(prop.HostId, "حجز مبدئي بانتظار السداد ⏳",
                $"الضيف {user.FullName} يحجز الآن، الحجز رقم {b.Code} ({b.CheckIn:yyyy-MM-dd} إلى {b.CheckOut:yyyy-MM-dd}) بانتظار إكمال الدفع.",
                "booking", $"/host/bookings?booking={b.Id}", external: false, subject: prop.Title);
            return Results.Ok(new { b.Id, b.Code, paymentId = started.Payment!.Id, redirectUrl = started.Payment.RedirectUrl });
        });

        // status (optional): upcoming | past | cancelled, used with page/pageSize by the mobile app's tabs.
        g.MapGet("/bookings", async (string? status, int? page, int? pageSize, HttpContext http, ClaimsPrincipal p, AppDb db) =>
        {
            var mine = db.Bookings.Where(b => b.GuestId == p.UserId());
            mine = status switch
            {
                "upcoming" => mine.Where(b => b.Status == BookingStatus.PendingPayment || b.Status == BookingStatus.Confirmed || b.Status == BookingStatus.CheckedIn)
                    .OrderBy(b => b.CheckIn),
                "past" => mine.Where(b => b.Status == BookingStatus.Completed).OrderByDescending(b => b.CheckIn),
                "cancelled" => mine.Where(b => b.Status == BookingStatus.Cancelled).OrderByDescending(b => b.CheckIn),
                _ => mine.OrderByDescending(b => b.CheckIn),
            };
            var list = await (await mine.Page(http, page, pageSize)).WithDetails().ToListAsync();
            // Strict policies forbid guest cancellation and date changes; the app hides those actions.
            var strict = await db.CancellationPolicies.Where(x => !x.GuestCanCancel).Select(x => x.Id).ToListAsync();
            var defaultStrict = await db.CancellationPolicies.AnyAsync(x => x.IsDefault && x.IsActive && !x.GuestCanCancel);
            return list.Select(b => BookingView(b, b.Property!.CancellationPolicyId is { } pid ? !strict.Contains(pid) : !defaultStrict));
        });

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
            if (b.GuestId == uid && b.Status == BookingStatus.Confirmed && !await BookingOps.GuestCanCancel(db, b)) return Results.BadRequest(new { error = "cancellation_not_allowed" });
            return Results.Ok(await cancellation.Compute(b, b.Property!, b.GuestId == uid ? CancelledBy.Guest : CancelledBy.Host, DateTime.UtcNow));
        });

        g.MapPost("/bookings/{id:guid}/cancel", async (Guid id, CancelReq? req, ClaimsPrincipal p, AppDb db, CancellationService cancellation, LedgerService ledger, Notifier notify, PaymentService payments) =>
        {
            var b = await db.Bookings.Include(x => x.Property).FirstOrDefaultAsync(x => x.Id == id && x.GuestId == p.UserId());
            if (b == null) return Results.NotFound();
            // A stay already under way can't be cancelled by the guest (support handles early departures).
            if (b.Status == BookingStatus.Confirmed && b.CheckIn < Saudi.Today) return Results.BadRequest(new { error = "stay_started" });
            return await BookingOps.Cancel(b, CancelledBy.Guest, p.UserId(), req?.Reason, db, cancellation, ledger, notify, payments);
        });

        g.MapPost("/bookings/{id:guid}/change-dates", async (Guid id, ChangeDatesReq req, ClaimsPrincipal p, AppDb db, PricingService pricing, Notifier notify, LedgerService ledger, PaymentService payments) =>
        {
            if (payments.CollectsRealMoney) return Results.Conflict(new { error = "change_needs_support" });
            var b = await db.Bookings.Include(x => x.Property).FirstOrDefaultAsync(x => x.Id == id && x.GuestId == p.UserId());
            if (b == null) return Results.NotFound();
            if (b.Status != BookingStatus.Confirmed) return Results.BadRequest(new { error = "cannot_change" });
            // Once the stay has started the dates are fixed; new dates must be in the future and in order.
            if (b.CheckIn <= Saudi.Today) return Results.BadRequest(new { error = "stay_started" });
            if (!await BookingOps.GuestCanCancel(db, b)) return Results.BadRequest(new { error = "cancellation_not_allowed" });
            if (req.CheckOut <= req.CheckIn || req.CheckIn < Saudi.Today) return Results.BadRequest(new { error = "invalid_dates" });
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

        // What this guest wrote about the stay, and what the host wrote about the guest, for one booking.
        g.MapGet("/bookings/{id:guid}/reviews", async (Guid id, ClaimsPrincipal p, AppDb db) =>
        {
            var b = await db.Bookings.FirstOrDefaultAsync(x => x.Id == id && x.GuestId == p.UserId());
            if (b == null) return Results.NotFound();
            var mine = await db.Reviews.FirstOrDefaultAsync(r => r.BookingId == id);
            var host = await db.GuestRatings.Where(r => r.BookingId == id && !r.IsHidden)
                .Select(r => new { r.Score, r.Comment, r.CreatedAt, r.UpdatedAt, host = r.Host!.FullName }).FirstOrDefaultAsync();
            return Results.Ok(new
            {
                canReview = mine == null && b.Status is BookingStatus.Completed or BookingStatus.CheckedIn,
                mine = mine == null ? null : new
                {
                    mine.Overall, mine.Accuracy, mine.Cleanliness, mine.Facilities, mine.HostScore, mine.Comment, mine.Photos, mine.HostReply,
                    mine.CreatedAt, mine.UpdatedAt, hidden = mine.IsHidden,
                    canEdit = !mine.IsHidden && Reviews.CanEdit(mine.CreatedAt), editableUntil = Reviews.EditableUntil(mine.CreatedAt),
                },
                hostRating = host,
            });
        });

        // The guest changes their review within Reviews.EditDays of posting it.
        g.MapPut("/bookings/{id:guid}/review", async (Guid id, ReviewReq req, ClaimsPrincipal p, AppDb db) =>
        {
            var r = await db.Reviews.FirstOrDefaultAsync(x => x.BookingId == id && x.GuestId == p.UserId());
            if (r == null) return Results.NotFound(new { error = "review_not_found" });
            if (r.IsHidden) return Results.BadRequest(new { error = "review_hidden" });
            if (!Reviews.CanEdit(r.CreatedAt)) return Results.BadRequest(new { error = "edit_window_closed" });
            int clamp(int v) => Math.Clamp(v, 1, 10);
            r.Overall = clamp(req.Overall); r.Accuracy = clamp(req.Accuracy); r.Cleanliness = clamp(req.Cleanliness);
            r.Facilities = clamp(req.Facilities); r.HostScore = clamp(req.HostScore); r.Comment = req.Comment;
            if (req.Photos != null) r.Photos = req.Photos.Where(u => u.StartsWith("/uploads/") || u.StartsWith("https://res.cloudinary.com/")).Take(6).ToList();
            r.UpdatedAt = DateTime.UtcNow;
            await db.SaveChangesAsync();
            await Reviews.Recalculate(db, r.PropertyId);
            return Results.Ok();
        });

        // Everything hosts wrote about this guest (visible to the guest themselves).
        g.MapGet("/me/ratings", async (HttpContext http, int? page, int? pageSize, ClaimsPrincipal p, AppDb db) =>
        {
            var q = db.GuestRatings.Where(r => r.GuestId == p.UserId() && !r.IsHidden);
            return new
            {
                average = Math.Round(await q.AverageAsync(r => (double?)r.Score) ?? 0, 1),
                count = await q.CountAsync(),
                items = await (page == null ? q.OrderByDescending(r => r.CreatedAt).Take(50) : await q.OrderByDescending(r => r.CreatedAt).Page(http, page, pageSize)).Select(r => new
                {
                    r.Score, r.Comment, r.CreatedAt, r.UpdatedAt, host = r.Host!.FullName, hostAvatar = r.Host.AvatarUrl,
                    property = db.Bookings.Where(b => b.Id == r.BookingId).Select(b => b.Property!.Title).FirstOrDefault(),
                    stay = db.Bookings.Where(b => b.Id == r.BookingId).Select(b => new { b.CheckIn, b.CheckOut }).FirstOrDefault(),
                }).ToListAsync(),
            };
        });

        g.MapPost("/bookings/{id:guid}/review", async (Guid id, ReviewReq req, ClaimsPrincipal p, AppDb db, Notifier notify) =>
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
            await Reviews.Recalculate(db, b.PropertyId);
            var prop = (await db.Properties.FindAsync(b.PropertyId))!;
            await notify.Send(prop.HostId, "تقييم جديد ⭐", $"قيّم ضيفك إقامته في {prop.Title}. يمكنك الرد على التقييم وتقييم الضيف أيضًا.", "review", "/host/reviews");
            return Results.Ok();
        });

        g.MapGet("/recommended", async (ClaimsPrincipal p, AppDb db) => await PublicEndpoints.Recommend(db, p.UserId(), 12));

        // Support tickets moved to SupportEndpoints.

        // Conversations, one per other person, with the unit they were about (from the latest message that named one).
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
