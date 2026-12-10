using System.Globalization;
using System.Security.Claims;
using System.Text;
using Microsoft.EntityFrameworkCore;
using MyProject.API.Data;
using MyProject.API.Services;

namespace MyProject.API.Endpoints;

public record DeviceReq(string Token, string? Platform, string? App = null);
public record PushSubReq(string Endpoint, string P256dh, string Auth);
public record SavedSearchReq(string Name, string Query);
public record FeedReq(string Name, string Url);
/// <remarks>The last five are optional: null leaves them as they are, so older clients (the website) don't clear them.</remarks>
public record ExtrasReq(string? TourismLicense, DateOnly? TourismLicenseExpiry, string? AccessCode, string? WifiName, string? WifiPassword, string? ArrivalGuide, Guid? AutoCleaningServiceId,
    string? CheckInMethod = null, string? CheckOutGuide = null, string? CheckInTime = null, string? CheckOutTime = null, int? CancellationPolicyId = null,
    AccessReq? Access = null);
/// <summary>Unit access (floor, unit number, photos). Sent as a whole; empty strings clear a photo.</summary>
public record AccessReq(int? Floor, string? UnitNumber, string? BuildingPhoto, string? EntrancePhoto, string? DoorPhoto, bool HasInnerDoor, string? InnerDoorPhoto);
public record TemplateReq(string Name, TemplateTrigger Trigger, string Body, Guid? PropertyId, bool IsActive, List<Guid>? PropertyIds = null, int OffsetDays = 0, string? SendTime = null);
public record TemplateRenderReq(string Body, Guid? BookingId, Guid? PropertyId, Guid? GuestId);
public record CouponReq(string Code, CouponKind Kind, decimal Value, decimal? MaxDiscount, decimal MinSubtotal, CouponFunding FundedBy, Guid? PropertyId,
    DateTime? StartsAt, DateTime? EndsAt, int? MaxUses, int MaxUsesPerUser, bool IsActive, string? Note);
public record ContentReq(string TitleAr, string TitleEn, string BodyAr, string BodyEn);
public record FaqReq(string QuestionAr, string QuestionEn, string AnswerAr, string AnswerEn, string Audience, int Order);
public record PermissionsReq(string[]? Sections);

/// <summary>Growth and operations features: push, saved searches, referrals, iCal, arrival guide, ZATCA invoices, coupons, analytics, CMS.</summary>
public static class GrowthEndpoints
{
    public static readonly Dictionary<string, string> DefaultSettings = new()
    {
        ["notify.whatsapp"] = "true", ["notify.sms"] = "true", ["notify.email"] = "true", ["otpChannel"] = "whatsapp",
        ["recommend.typeWeight"] = "3", ["recommend.cityWeight"] = "2", ["recommend.priceWeight"] = "1", ["recommend.ratingWeight"] = "0.1", ["recommend.featuredBoost"] = "0.5",
        ["requireTourismLicense"] = "false", ["autoCompleteBookings"] = "true",
        ["seller.name"] = "منصة ديار", ["seller.vatNumber"] = "", ["seller.crNumber"] = "", ["seller.address"] = "المملكة العربية السعودية",
        ["referral.welcomePercent"] = "10", ["referral.rewardPercent"] = "10", ["referral.maxDiscount"] = "300",
    };

    static readonly (string Key, string TitleAr, string TitleEn)[] Pages =
    [
        ("about", "من نحن", "About us"), ("terms", "الشروط والأحكام", "Terms & conditions"), ("privacy", "سياسة الخصوصية", "Privacy policy"),
        ("guarantee", "ضمان ديار", "Deiyar guarantee"), ("cancellation", "سياسة الإلغاء", "Cancellation policy"),
    ];

    public static async Task EnsureContent(AppDb db)
    {
        var keys = await db.Settings.Select(s => s.Key).ToListAsync();
        foreach (var (k, v) in DefaultSettings.Where(d => !keys.Contains(d.Key))) db.Settings.Add(new Setting { Key = k, Value = v });
        var pages = await db.ContentPages.Select(p => p.Key).ToListAsync();
        foreach (var (k, ar, en) in Pages.Where(p => !pages.Contains(p.Key)))
            db.ContentPages.Add(new ContentPage { Key = k, TitleAr = ar, TitleEn = en, BodyAr = "", BodyEn = "" });
        if (!await db.Faq.AnyAsync())
            db.Faq.AddRange(
                new FaqItem { Order = 1, QuestionAr = "كيف أحجز؟", QuestionEn = "How do I book?", AnswerAr = "اختر الوحدة والتواريخ ثم ادفع بالطريقة المناسبة لك، ويصلك التأكيد فورًا.", AnswerEn = "Pick a place and dates, pay with your preferred method and you get the confirmation instantly." },
                new FaqItem { Order = 2, QuestionAr = "هل يمكنني إلغاء الحجز؟", QuestionEn = "Can I cancel?", AnswerAr = "نعم، حسب سياسة الإلغاء الظاهرة في صفحة الوحدة قبل الدفع.", AnswerEn = "Yes, under the cancellation policy shown on the listing before you pay." },
                new FaqItem { Order = 3, QuestionAr = "متى يظهر الموقع الدقيق وتعليمات الدخول؟", QuestionEn = "When do I get the exact location and entry instructions?", AnswerAr = "بعد تأكيد الحجز يظهر الموقع الدقيق، وتظهر تعليمات الدخول ورمز القفل يوم الوصول.", AnswerEn = "The exact pin shows once the booking is confirmed; entry instructions and the lock code on arrival day." },
                new FaqItem { Order = 4, Audience = "host", QuestionAr = "متى تصلني أرباحي؟", QuestionEn = "When am I paid?", AnswerAr = "بعد بدء الإقامة تتحول المستحقات إلى حسابك البنكي حسب جدول التحويلات.", AnswerEn = "After the stay starts, earnings are transferred to your bank account on the payout schedule." },
                new FaqItem { Order = 5, Audience = "host", QuestionAr = "هل أحتاج ترخيص وزارة السياحة؟", QuestionEn = "Do I need a tourism licence?", AnswerAr = "نعم، نظام وحدات الضيافة السياحية في المملكة يتطلب ترخيصًا من وزارة السياحة لكل وحدة.", AnswerEn = "Yes, Saudi regulations require a Ministry of Tourism licence for each short-term rental unit." });
        await db.SaveChangesAsync();
    }

    public static void MapGrowth(this WebApplication app)
    {
        var api = app.MapGroup("/api");

        // ---------- Public ----------
        api.MapGet("/push/key", async (AppDb db, IConfiguration config) => new { publicKey = (await WebPushService.Keys(db, config)).Public });
        api.MapGet("/content/{key}", async (string key, AppDb db) => await db.ContentPages.FindAsync(key) is { } p ? Results.Ok(p) : Results.NotFound());
        api.MapGet("/faq", async (string? audience, AppDb db) => await db.Faq.Where(f => audience == null || f.Audience == audience).OrderBy(f => f.Order).ToListAsync());
        api.MapGet("/stories", async (AppDb db) => await db.Offers.Where(o => o.IsActive && o.Kind == "story").OrderBy(o => o.Order).ToListAsync());

        // Public iCal export for Airbnb / Booking.com / Gathern "import calendar". The token keeps the link unguessable.
        app.MapGet("/api/ical/{id:guid}/{token}.ics", async (Guid id, string token, AppDb db, CalendarSync sync) =>
        {
            var p = await db.Properties.FirstOrDefaultAsync(x => x.Id == id && x.IcalToken == token);
            return p == null ? Results.NotFound() : Results.Text(await sync.Export(p), "text/calendar; charset=utf-8");
        });

        // ---------- Signed-in ----------
        var me = app.MapGroup("/api/me").RequireAuthorization();

        me.MapPost("/push", async (PushSubReq r, ClaimsPrincipal p, AppDb db) =>
        {
            if (string.IsNullOrWhiteSpace(r.Endpoint) || !r.Endpoint.StartsWith("https://")) return Results.BadRequest();
            var uid = p.UserId();
            var existing = await db.PushSubscriptions.FirstOrDefaultAsync(s => s.Endpoint == r.Endpoint);
            if (existing != null) { existing.UserId = uid; existing.P256dh = r.P256dh; existing.Auth = r.Auth; }
            else db.PushSubscriptions.Add(new PushSubscription { UserId = uid, Endpoint = r.Endpoint, P256dh = r.P256dh, Auth = r.Auth });
            await db.SaveChangesAsync();
            return Results.Ok();
        });
        // Mobile apps: register this phone's Firebase token after login (and whenever it changes), remove it on logout.
        me.MapPost("/devices", async (DeviceReq r, ClaimsPrincipal p, AppDb db) =>
        {
            var token = (r.Token ?? "").Trim();
            if (token.Length is < 20 or > 512) return Results.BadRequest(new { error = "invalid_token" });
            var platform = r.Platform?.ToLowerInvariant() is "ios" or "android" ? r.Platform.ToLowerInvariant() : "other";
            var app = r.App?.ToLowerInvariant() == "host" ? "host" : "guest";
            // A token belongs to one phone; if someone else logs in on it, it moves to them.
            var d = await db.DeviceTokens.FirstOrDefaultAsync(x => x.Token == token);
            if (d == null) db.DeviceTokens.Add(d = new DeviceToken { Token = token });
            d.UserId = p.UserId(); d.Platform = platform; d.App = app; d.LastSeenAt = DateTime.UtcNow;
            await db.SaveChangesAsync();
            return Results.Ok();
        });
        me.MapPost("/devices/remove", async (DeviceReq r, ClaimsPrincipal p, AppDb db) =>
        {
            await db.DeviceTokens.Where(x => x.Token == r.Token && x.UserId == p.UserId()).ExecuteDeleteAsync();
            return Results.Ok();
        });

        me.MapPost("/push/remove", async (PushSubReq r, AppDb db) => { await db.PushSubscriptions.Where(s => s.Endpoint == r.Endpoint).ExecuteDeleteAsync(); return Results.Ok(); });

        me.MapGet("/saved-searches", async (ClaimsPrincipal p, AppDb db) => await db.SavedSearches.Where(s => s.UserId == p.UserId()).OrderByDescending(s => s.CreatedAt).ToListAsync());
        me.MapPost("/saved-searches", async (SavedSearchReq r, ClaimsPrincipal p, AppDb db) =>
        {
            var uid = p.UserId();
            if (await db.SavedSearches.CountAsync(s => s.UserId == uid) >= 20) return Results.BadRequest(new { error = "too_many" });
            var s = new SavedSearch { UserId = uid, Name = (r.Name ?? "").Trim() is { Length: > 0 } n ? n[..Math.Min(n.Length, 80)] : "بحث محفوظ", Query = (r.Query ?? "").TrimStart('?') };
            db.SavedSearches.Add(s);
            await db.SaveChangesAsync();
            return Results.Ok(s);
        });
        me.MapDelete("/saved-searches/{id:int}", async (int id, ClaimsPrincipal p, AppDb db) =>
        { await db.SavedSearches.Where(s => s.Id == id && s.UserId == p.UserId()).ExecuteDeleteAsync(); return Results.Ok(); });

        me.MapGet("/referral", async (ClaimsPrincipal p, AppDb db, ReferralService referrals) =>
        {
            var u = (await db.Users.FindAsync(p.UserId()))!;
            var code = await referrals.EnsureCode(u);
            var invited = await db.Users.Where(x => x.ReferredById == u.Id).Select(x => new { x.FullName, x.CreatedAt, x.ReferralRewarded }).ToListAsync();
            var coupons = await db.Coupons.Where(c => c.UserId == u.Id && c.IsActive && c.UsedCount < (c.MaxUses ?? int.MaxValue) && (c.EndsAt == null || c.EndsAt > DateTime.UtcNow))
                .Select(c => new { c.Code, c.Value, c.Kind, c.EndsAt, c.Note }).ToListAsync();
            return Results.Ok(new { code, invited, coupons, welcomePercent = (await db.Settings.FindAsync("referral.welcomePercent"))?.Value });
        });

        // ---------- Booking documents (guest, owner or admin) ----------
        api.MapGet("/bookings/{id:guid}/invoice", async (Guid id, ClaimsPrincipal p, AppDb db) =>
        {
            var uid = p.UserId();
            var b = await db.Bookings.Include(x => x.Property).ThenInclude(x => x!.City).Include(x => x.Guest).FirstOrDefaultAsync(x => x.Id == id);
            if (b == null || (b.GuestId != uid && b.Property!.HostId != uid && !p.IsInRole("Admin"))) return Results.NotFound();
            if (b.Status is BookingStatus.PendingPayment) return Results.BadRequest(new { error = "not_paid" });
            var s = await db.Settings.Where(x => x.Key.StartsWith("seller.")).ToDictionaryAsync(x => x.Key, x => x.Value);
            var issued = b.ConfirmedAt ?? b.CreatedAt;
            var seller = s.GetValueOrDefault("seller.name", "منصة ديار");
            var vatNo = s.GetValueOrDefault("seller.vatNumber", "");
            var qr = Zatca.Tlv(seller, vatNo, issued, b.Total - b.Deposit, b.Vat);
            return Results.Ok(new
            {
                number = $"INV-{b.Code}", issuedAt = issued, type = "فاتورة ضريبية مبسطة · Simplified tax invoice",
                seller = new { name = seller, vatNumber = vatNo, crNumber = s.GetValueOrDefault("seller.crNumber", ""), address = s.GetValueOrDefault("seller.address", "") },
                buyer = new { b.Guest!.FullName, b.Guest.Phone },
                booking = new { b.Code, b.CheckIn, b.CheckOut, b.Nights, property = b.Property!.Title, city = b.Property.City?.NameAr, b.Status },
                lines = new object[]
                {
                    new { label = $"إقامة {b.Nights} ليلة · {b.Property.Title}", amount = b.Subtotal },
                    b.Discount > 0 ? new { label = $"خصم {b.CouponCode}", amount = -b.Discount } : null!,
                    new { label = "رسوم الخدمة", amount = b.ServiceFee },
                }.Where(x => x != null),
                b.Subtotal, discount = b.Discount, b.ServiceFee, taxable = b.Total - b.Deposit - b.Vat, b.Vat, deposit = b.Deposit, b.Total,
                refunded = b.Refund, vatPercent = await new PricingService(db).Setting("vatPercent", 15),
                qrBase64 = qr, qrSvg = Zatca.QrSvg(qr), zatcaReady = vatNo.Length == 15,
            });
        }).RequireAuthorization();

        // Arrival guide: lock code, Wi-Fi and directions. Visible to the guest only from check-in day until check-out.
        api.MapGet("/bookings/{id:guid}/arrival", async (Guid id, ClaimsPrincipal p, AppDb db) =>
        {
            var uid = p.UserId();
            var b = await db.Bookings.Include(x => x.Property).FirstOrDefaultAsync(x => x.Id == id && (x.GuestId == uid || x.Property!.HostId == uid));
            if (b == null) return Results.NotFound();
            var today = Saudi.Today;
            var open = b.Property!.HostId == uid || (b.Status is BookingStatus.Confirmed or BookingStatus.CheckedIn && today >= b.CheckIn && today <= b.CheckOut);
            var x = b.Property;
            return Results.Ok(new
            {
                open, opensOn = b.CheckIn, checkInTime = x.CheckInTime, checkOutTime = x.CheckOutTime, address = x.Address, lat = x.Lat, lng = x.Lng,
                accessCode = open ? x.AccessCode : null, wifiName = open ? x.WifiName : null, wifiPassword = open ? x.WifiPassword : null,
                guide = open ? x.ArrivalGuide : null, checkOutGuide = open ? x.CheckOutGuide : null,
                // How the guest gets in is not secret, so it shows before check-in day too.
                checkInMethod = x.CheckInMethod,
                access = open ? new
                {
                    floor = x.AccessFloor, unitNumber = x.AccessUnitNumber, buildingPhoto = x.AccessBuildingPhoto, entrancePhoto = x.AccessEntrancePhoto,
                    doorPhoto = x.AccessDoorPhoto, hasInnerDoor = x.AccessHasInnerDoor, innerDoorPhoto = x.AccessHasInnerDoor ? x.AccessInnerDoorPhoto : null,
                } : null,
                hasGuide = x.AccessCode != null || x.ArrivalGuide != null || x.WifiName != null || x.CheckOutGuide != null || x.AccessBuildingPhoto != null || x.AccessUnitNumber != null,
            });
        }).RequireAuthorization();

        api.MapGet("/coupons/check", async (string code, Guid propertyId, DateOnly checkIn, DateOnly checkOut, ClaimsPrincipal p, AppDb db, PricingService pricing, CouponService coupons) =>
        {
            var prop = await db.Properties.FindAsync(propertyId);
            if (prop == null || checkOut <= checkIn) return Results.BadRequest(new { error = "invalid" });
            var q = await pricing.QuoteAsync(prop, checkIn, checkOut);
            var (c, discount, error) = await coupons.Evaluate(code, p.UserId(), propertyId, q.Subtotal);
            if (error != null || c == null) return Results.BadRequest(new { error = error ?? "coupon_invalid" });
            var priced = await PriceWithCoupon(db, pricing, q, discount, c.FundedBy);
            return Results.Ok(new { code = c.Code, discount, total = priced.Total, serviceFee = priced.ServiceFee, vat = priced.Vat });
        }).RequireAuthorization();

        // ---------- Host ----------
        var host = app.MapGroup("/api/host").RequireAuthorization(pol => pol.RequireRole("Host"));


        host.MapGet("/properties/{id:guid}/extras", async (Guid id, ClaimsPrincipal p, HttpContext http, AppDb db) =>
        {
            var x = await db.Properties.FirstOrDefaultAsync(x => x.Id == id && x.HostId == p.UserId());
            if (x == null) return Results.NotFound();
            var site = $"{http.Request.Scheme}://{http.Request.Host}";
            return Results.Ok(new
            {
                x.TourismLicense, x.TourismLicenseExpiry, x.AccessCode, x.WifiName, x.WifiPassword, x.ArrivalGuide, x.AutoCleaningServiceId,
                x.CheckInMethod, x.CheckOutGuide, x.CheckInTime, x.CheckOutTime, x.CancellationPolicyId,
                access = new
                {
                    floor = x.AccessFloor, unitNumber = x.AccessUnitNumber, buildingPhoto = x.AccessBuildingPhoto, entrancePhoto = x.AccessEntrancePhoto,
                    doorPhoto = x.AccessDoorPhoto, hasInnerDoor = x.AccessHasInnerDoor, innerDoorPhoto = x.AccessInnerDoorPhoto,
                },
                icalUrl = $"{site}/api/ical/{x.Id}/{x.IcalToken}.ics",
                feeds = await db.CalendarFeeds.Where(f => f.PropertyId == id).OrderBy(f => f.Id).ToListAsync(),
                cleaningServices = await db.Services.Where(s => s.IsActive).OrderBy(s => s.Price).Select(s => new { s.Id, s.Title, s.Price, provider = s.Provider!.FullName }).Take(50).ToListAsync(),
            });
        });
        host.MapPut("/properties/{id:guid}/extras", async (Guid id, ExtrasReq r, ClaimsPrincipal p, AppDb db) =>
        {
            var x = await db.Properties.FirstOrDefaultAsync(x => x.Id == id && x.HostId == p.UserId());
            if (x == null) return Results.NotFound();
            string? Clean(string? v, int max) => string.IsNullOrWhiteSpace(v) ? null : v.Trim()[..Math.Min(v.Trim().Length, max)];
            x.TourismLicense = Clean(r.TourismLicense, 40); x.TourismLicenseExpiry = r.TourismLicenseExpiry;
            x.AccessCode = Clean(r.AccessCode, 60); x.WifiName = Clean(r.WifiName, 60); x.WifiPassword = Clean(r.WifiPassword, 60);
            x.ArrivalGuide = Clean(r.ArrivalGuide, 4000);
            if (r.CheckInMethod != null)
            {
                var m = Clean(r.CheckInMethod, 20);
                if (m != null && m is not ("SmartLock" or "Keypad" or "KeyBox" or "Reception" or "HostMeets")) return Results.BadRequest(new { error = "invalid_method" });
                x.CheckInMethod = m;
            }
            if (r.CheckOutGuide != null) x.CheckOutGuide = Clean(r.CheckOutGuide, 4000);
            if (r.Access is { } a)
            {
                // Photos must be our own uploads, never an outside link.
                static bool Ours(string? u) => string.IsNullOrWhiteSpace(u) || u.StartsWith("/uploads/") || u.StartsWith("https://res.cloudinary.com/");
                if (!Ours(a.BuildingPhoto) || !Ours(a.EntrancePhoto) || !Ours(a.DoorPhoto) || !Ours(a.InnerDoorPhoto)) return Results.BadRequest(new { error = "invalid_files" });
                if (a.Floor is < -5 or > 200) return Results.BadRequest(new { error = "invalid_floor" });
                x.AccessFloor = a.Floor; x.AccessUnitNumber = Clean(a.UnitNumber, 20);
                x.AccessBuildingPhoto = Clean(a.BuildingPhoto, 500); x.AccessEntrancePhoto = Clean(a.EntrancePhoto, 500); x.AccessDoorPhoto = Clean(a.DoorPhoto, 500);
                x.AccessHasInnerDoor = a.HasInnerDoor; x.AccessInnerDoorPhoto = a.HasInnerDoor ? Clean(a.InnerDoorPhoto, 500) : null;
            }
            static bool Time(string? t) => t != null && TimeOnly.TryParse(t, out _);
            if (r.CheckInTime != null) { if (!Time(r.CheckInTime)) return Results.BadRequest(new { error = "invalid_time" }); x.CheckInTime = TimeOnly.Parse(r.CheckInTime).ToString("HH:mm"); }
            if (r.CheckOutTime != null) { if (!Time(r.CheckOutTime)) return Results.BadRequest(new { error = "invalid_time" }); x.CheckOutTime = TimeOnly.Parse(r.CheckOutTime).ToString("HH:mm"); }
            if (r.CancellationPolicyId is { } pid && pid != x.CancellationPolicyId)
            {
                var policy = await db.CancellationPolicies.Include(c => c.Rules).FirstOrDefaultAsync(c => c.Id == pid && c.IsActive);
                if (policy == null) return Results.BadRequest(new { error = "invalid_policy" });
                // Same text and badge as the listing form: "Free cancellation" = full refund on the guest's earliest rule.
                x.CancellationPolicyId = policy.Id;
                x.CancellationPolicy = $"{policy.NameAr}: {policy.Description}";
                x.FreeCancellation = policy.Rules.Any(rr => rr.CancelledBy == CancelledBy.Guest && rr.RefundPercent >= 100);
            }
            x.AutoCleaningServiceId = r.AutoCleaningServiceId is { } sid && await db.Services.AnyAsync(s => s.Id == sid && s.IsActive) ? sid : null;
            await db.SaveChangesAsync();
            return Results.Ok();
        });

        host.MapPost("/properties/{id:guid}/feeds", async (Guid id, FeedReq r, ClaimsPrincipal p, AppDb db, CalendarSync sync) =>
        {
            if (!await db.Properties.AnyAsync(x => x.Id == id && x.HostId == p.UserId())) return Results.NotFound();
            var url = (r.Url ?? "").Trim().Replace("webcal://", "https://");
            if (!Uri.TryCreate(url, UriKind.Absolute, out var uri) || uri.Scheme != "https" || uri.IsLoopback) return Results.BadRequest(new { error = "invalid_url" });
            if (await db.CalendarFeeds.CountAsync(f => f.PropertyId == id) >= 5) return Results.BadRequest(new { error = "too_many" });
            var f = new CalendarFeed { PropertyId = id, Name = string.IsNullOrWhiteSpace(r.Name) ? uri.Host : r.Name.Trim()[..Math.Min(r.Name.Trim().Length, 40)], Url = url };
            db.CalendarFeeds.Add(f);
            await db.SaveChangesAsync();
            var error = await sync.Sync(f);
            return Results.Ok(new { f.Id, f.Name, f.BlockedNights, f.LastSyncedAt, f.LastError, error });
        });
        host.MapPost("/feeds/{feedId:int}/sync", async (int feedId, ClaimsPrincipal p, AppDb db, CalendarSync sync) =>
        {
            var f = await db.CalendarFeeds.FirstOrDefaultAsync(x => x.Id == feedId && db.Properties.Any(pr => pr.Id == x.PropertyId && pr.HostId == p.UserId()));
            if (f == null) return Results.NotFound();
            var error = await sync.Sync(f);
            return Results.Ok(new { f.Id, f.BlockedNights, f.LastSyncedAt, f.LastError, error });
        });
        host.MapDelete("/feeds/{feedId:int}", async (int feedId, ClaimsPrincipal p, AppDb db) =>
        {
            await db.CalendarFeeds.Where(x => x.Id == feedId && db.Properties.Any(pr => pr.Id == x.PropertyId && pr.HostId == p.UserId())).ExecuteDeleteAsync();
            return Results.Ok();
        });

        host.MapGet("/templates", async (ClaimsPrincipal p, AppDb db) =>
        {
            var uid = p.UserId();
            // A host starts with the common replies so the page is never empty on first visit.
            if (!await db.MessageTemplates.AnyAsync(t => t.HostId == uid))
            {
                db.MessageTemplates.AddRange(TemplateText.Defaults.Select(d => new MessageTemplate { HostId = uid, Name = d.Name, Body = d.Body, Trigger = TemplateTrigger.Manual }));
                await db.SaveChangesAsync();
            }
            return await db.MessageTemplates.Where(t => t.HostId == uid).OrderByDescending(t => t.UpdatedAt).ToListAsync();
        });
        // Each listing with the placeholder values it is missing, for the "add missing details" warnings.
        host.MapGet("/templates/listings", async (ClaimsPrincipal p, AppDb db) =>
            (await db.Properties.Include(x => x.Images).Include(x => x.District).Where(x => x.HostId == p.UserId()).OrderBy(x => x.Title).ToListAsync())
                .Select(x => new { x.Id, x.Title, image = x.Images.OrderBy(i => i.Order).Select(i => i.Url).FirstOrDefault(), missing = TemplateText.MissingFor(x) }));
        // Fills a reply for one conversation; the same text the scheduler would send.
        host.MapPost("/templates/render", async (TemplateRenderReq r, ClaimsPrincipal p, AppDb db) =>
        {
            var uid = p.UserId();
            var b = r.BookingId is { } bid ? await db.Bookings.Include(x => x.Property).ThenInclude(x => x!.City).Include(x => x.Property).ThenInclude(x => x!.District).Include(x => x.Guest)
                .FirstOrDefaultAsync(x => x.Id == bid && x.Property!.HostId == uid) : null;
            var prop = b?.Property ?? (r.PropertyId is { } pid ? await db.Properties.Include(x => x.City).Include(x => x.District).FirstOrDefaultAsync(x => x.Id == pid && x.HostId == uid) : null);
            var guest = b?.Guest ?? (r.GuestId is { } gid ? await db.Users.FirstOrDefaultAsync(u => u.Id == gid) : null);
            var host = await db.Users.FirstAsync(u => u.Id == uid);
            var (text, missing) = TemplateText.Render(r.Body ?? "", b, prop, guest, host);
            return Results.Ok(new { text, missing });
        });
        host.MapPost("/templates", async (TemplateReq r, ClaimsPrincipal p, AppDb db) =>
        {
            if (string.IsNullOrWhiteSpace(r.Body)) return Results.BadRequest(new { error = "body_required" });
            var t = new MessageTemplate { HostId = p.UserId() };
            Apply(t, r);
            db.MessageTemplates.Add(t);
            await db.SaveChangesAsync();
            return Results.Ok(t);
        });
        host.MapPut("/templates/{id:int}", async (int id, TemplateReq r, ClaimsPrincipal p, AppDb db) =>
        {
            var t = await db.MessageTemplates.FirstOrDefaultAsync(x => x.Id == id && x.HostId == p.UserId());
            if (t == null) return Results.NotFound();
            Apply(t, r);
            await db.SaveChangesAsync();
            return Results.Ok(t);
        });
        host.MapDelete("/templates/{id:int}", async (int id, ClaimsPrincipal p, AppDb db) =>
        { await db.MessageTemplates.Where(x => x.Id == id && x.HostId == p.UserId()).ExecuteDeleteAsync(); return Results.Ok(); });

        // Monthly statement: every stay that checks out in the month, with the owner's net.
        host.MapGet("/statement", async (string? month, string? format, ClaimsPrincipal p, AppDb db) =>
        {
            var start = DateOnly.TryParseExact(month + "-01", "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var m) ? m : new DateOnly(Saudi.Today.Year, Saudi.Today.Month, 1);
            var end = start.AddMonths(1);
            var uid = p.UserId();
            var rows = await db.Bookings.Where(b => b.Property!.HostId == uid && b.CheckOut > start && b.CheckOut <= end && b.Status != BookingStatus.PendingPayment)
                .OrderBy(b => b.CheckIn)
                .Select(b => new { b.Code, property = b.Property!.Title, guest = b.Guest!.FullName, b.CheckIn, b.CheckOut, b.Status, b.Subtotal, b.HostFundedDiscount, b.HostCommission, b.CancellationPenalty, b.Refund })
                .ToListAsync();
            var lines = rows.Select(r =>
            {
                var cancelled = r.Status == BookingStatus.Cancelled;
                var net = cancelled ? -r.CancellationPenalty : r.Subtotal - r.HostFundedDiscount - r.HostCommission;
                return new { r.Code, r.property, r.guest, r.CheckIn, r.CheckOut, status = r.Status.ToString(), nights = r.CheckOut.DayNumber - r.CheckIn.DayNumber, gross = cancelled ? 0 : r.Subtotal, commission = cancelled ? 0 : r.HostCommission, discount = cancelled ? 0 : r.HostFundedDiscount, penalty = r.CancellationPenalty, net };
            }).ToList();
            var (fromUtc, toUtc) = (DateTime.SpecifyKind(start.ToDateTime(TimeOnly.MinValue).AddHours(-3), DateTimeKind.Utc), DateTime.SpecifyKind(end.ToDateTime(TimeOnly.MinValue).AddHours(-3), DateTimeKind.Utc));
            var payouts = await db.Transfers.Where(t => t.RecipientId == uid && t.Kind == TransferKind.HostPayout && t.Status == TransferStatus.Paid && t.PaidAt >= fromUtc && t.PaidAt < toUtc)
                .Select(t => new { t.Code, t.Amount, t.PaidAt, t.Reference }).ToListAsync();
            if (format == "csv")
            {
                var sb = new StringBuilder("﻿الحجز,الوحدة,الضيف,الوصول,المغادرة,الحالة,الليالي,الإجمالي,العمولة,خصم على المالك,غرامة,الصافي\n");
                foreach (var l in lines) sb.Append($"{l.Code},\"{l.property.Replace("\"", "'")}\",\"{l.guest.Replace("\"", "'")}\",{l.CheckIn:yyyy-MM-dd},{l.CheckOut:yyyy-MM-dd},{l.status},{l.nights},{l.gross},{l.commission},{l.discount},{l.penalty},{l.net}\n");
                sb.Append($",,,,,,{lines.Sum(l => l.nights)},{lines.Sum(l => l.gross)},{lines.Sum(l => l.commission)},{lines.Sum(l => l.discount)},{lines.Sum(l => l.penalty)},{lines.Sum(l => l.net)}\n");
                return Results.File(Encoding.UTF8.GetBytes(sb.ToString()), "text/csv; charset=utf-8", $"deiyar-statement-{start:yyyy-MM}.csv");
            }
            return Results.Ok(new
            {
                month = start.ToString("yyyy-MM"), lines, payouts,
                totals = new { nights = lines.Sum(l => l.nights), gross = lines.Sum(l => l.gross), commission = lines.Sum(l => l.commission), discount = lines.Sum(l => l.discount), penalty = lines.Sum(l => l.penalty), net = lines.Sum(l => l.net), paidOut = payouts.Sum(x => x.Amount) },
            });
        });

        // Price suggestion from similar approved listings (same city and type) and this unit's own occupancy.
        host.MapGet("/properties/{id:guid}/price-suggestion", async (Guid id, ClaimsPrincipal p, AppDb db) =>
        {
            var x = await db.Properties.FirstOrDefaultAsync(x => x.Id == id && x.HostId == p.UserId());
            if (x == null) return Results.NotFound();
            var peers = await db.Properties.Where(o => o.Id != id && o.Status == PropertyStatus.Approved && o.CityId == x.CityId && o.TypeId == x.TypeId)
                .Select(o => new { o.PricePerNight, o.Capacity, o.Rating }).ToListAsync();
            if (peers.Count < 3) peers = await db.Properties.Where(o => o.Id != id && o.Status == PropertyStatus.Approved && o.TypeId == x.TypeId).Select(o => new { o.PricePerNight, o.Capacity, o.Rating }).ToListAsync();
            var prices = peers.Select(o => o.PricePerNight).OrderBy(v => v).ToList();
            decimal Pct(double q) => prices.Count == 0 ? x.PricePerNight : prices[(int)Math.Clamp(Math.Round(q * (prices.Count - 1)), 0, prices.Count - 1)];
            var today = Saudi.Today;
            var from = today.AddDays(-60);
            var booked = await db.Bookings.Where(b => b.PropertyId == id && b.Status != BookingStatus.Cancelled && b.Status != BookingStatus.PendingPayment && b.CheckOut > from && b.CheckIn < today)
                .Select(b => new { b.CheckIn, b.CheckOut }).ToListAsync();
            var nights = booked.Sum(b => Math.Min(b.CheckOut.DayNumber, today.DayNumber) - Math.Max(b.CheckIn.DayNumber, from.DayNumber));
            var occupancy = Math.Round(nights / 60.0 * 100, 0);
            var median = Pct(0.5);
            // High occupancy → room to raise; low → nudge down. Never more than ±15% from the market median.
            var factor = occupancy >= 70 ? 1.10m : occupancy >= 45 ? 1.0m : occupancy >= 20 ? 0.95m : 0.9m;
            if (x.Rating >= 4.7) factor += 0.05m;
            var suggested = Math.Round(Math.Clamp(median * factor, median * 0.85m, median * 1.15m) / 5) * 5;
            var weekend = Math.Round(suggested * 1.2m / 5) * 5;
            return Results.Ok(new { current = x.PricePerNight, suggested, weekend, low = Pct(0.25), median, high = Pct(0.75), peers = prices.Count, occupancy });
        });

        // ---------- Admin ----------
        var admin = app.MapGroup("/api/admin").RequireAuthorization(pol => pol.RequireRole("Admin"));

        // campaigns=true: only campaign codes (personal referral codes are counted in /coupons/personal-stats).
        admin.MapGet("/coupons", async (bool? campaigns, HttpContext http, int? page, int? pageSize, AppDb db) =>
        {
            var q = db.Coupons.Where(c => campaigns != true || c.UserId == null).OrderByDescending(c => c.CreatedAt);
            return page == null ? await q.Take(300).ToListAsync() : await (await q.Page(http, page, pageSize)).ToListAsync();
        });
        admin.MapGet("/coupons/personal-stats", async (AppDb db) => new
        {
            count = await db.Coupons.CountAsync(c => c.UserId != null),
            used = await db.Coupons.CountAsync(c => c.UserId != null && c.UsedCount > 0),
        });
        admin.MapPost("/coupons", async (CouponReq r, AppDb db, AuditService audit) =>
        {
            var code = CouponService.Normalize(r.Code);
            if (code.Length < 3 || r.Value <= 0 || (r.Kind == CouponKind.Percent && r.Value > 100)) return Results.BadRequest(new { error = "invalid" });
            if (await db.Coupons.AnyAsync(c => c.Code == code)) return Results.Conflict(new { error = "code_taken" });
            var c = new Coupon();
            Apply(c, r, code);
            db.Coupons.Add(c);
            audit.Log("coupon.create", "Coupon", code, $"{r.Value}{(r.Kind == CouponKind.Percent ? "%" : " ر.س")}");
            await db.SaveChangesAsync();
            return Results.Ok(c);
        });
        admin.MapPut("/coupons/{id:int}", async (int id, CouponReq r, AppDb db, AuditService audit) =>
        {
            var c = await db.Coupons.FindAsync(id);
            if (c == null) return Results.NotFound();
            if (r.Value <= 0 || (r.Kind == CouponKind.Percent && r.Value > 100)) return Results.BadRequest(new { error = "invalid" });
            Apply(c, r, c.Code);
            audit.Log("coupon.update", "Coupon", c.Code);
            await db.SaveChangesAsync();
            return Results.Ok(c);
        });

        admin.MapGet("/analytics", async (int? days, AppDb db) =>
        {
            var since = DateTime.UtcNow.AddDays(-(days ?? 30));
            var logs = db.SearchLogs.Where(s => s.At >= since);
            var cities = await db.Cities.ToDictionaryAsync(c => c.Id, c => c.NameAr);
            var types = await db.PropertyTypes.ToDictionaryAsync(t => t.Id, t => t.NameAr);
            var topText = await logs.Where(s => s.Text != null && s.Text != "").GroupBy(s => s.Text!.ToLower()).Select(g => new { text = g.Key, count = g.Count(), zero = g.Count(x => x.Results == 0) }).OrderByDescending(g => g.count).Take(20).ToListAsync();
            var zero = await logs.Where(s => s.Results == 0).GroupBy(s => new { s.CityId, s.TypeId, s.Text }).Select(g => new { g.Key.CityId, g.Key.TypeId, g.Key.Text, count = g.Count() }).OrderByDescending(g => g.count).Take(20).ToListAsync();
            var byCity = await logs.Where(s => s.CityId != null).GroupBy(s => s.CityId).Select(g => new { id = g.Key, count = g.Count(), zero = g.Count(x => x.Results == 0) }).OrderByDescending(g => g.count).Take(15).ToListAsync();
            var searches = await logs.CountAsync();
            var views = await db.PropertyViews.CountAsync(v => v.At >= since);
            var started = await db.Bookings.CountAsync(b => b.CreatedAt >= since);
            var paid = await db.Bookings.CountAsync(b => b.CreatedAt >= since && b.Status != BookingStatus.PendingPayment
                && !(b.Status == BookingStatus.Cancelled && b.CancellationReason != null && b.CancellationReason.StartsWith("payment_")));
            var completed = await db.Bookings.CountAsync(b => b.CreatedAt >= since && b.Status == BookingStatus.Completed);
            return new
            {
                funnel = new[] { new { step = "بحث", count = searches }, new { step = "مشاهدة وحدة", count = views }, new { step = "بدء حجز", count = started }, new { step = "دفع", count = paid }, new { step = "إقامة مكتملة", count = completed } },
                topText,
                zero = zero.Select(z => new { city = z.CityId is { } c ? cities.GetValueOrDefault(c) : null, type = z.TypeId is { } t ? types.GetValueOrDefault(t) : null, z.Text, z.count }),
                byCity = byCity.Select(c => new { city = cities.GetValueOrDefault(c.id!.Value), c.count, c.zero }),
            };
        });

        // Accounts sharing one device or network: a common sign of fake reviews, coupon abuse or banned users coming back.
        admin.MapGet("/duplicates", async (HttpContext http, int? page, int? pageSize, AppDb db) =>
        {
            var since = DateTime.UtcNow.AddDays(-90);
            var events = await db.LoginEvents.Where(e => e.At >= since).Select(e => new { e.UserId, e.DeviceId, e.Ip }).Distinct().ToListAsync();
            var users = await db.Users.Where(u => events.Select(e => e.UserId).Contains(u.Id)).ToDictionaryAsync(u => u.Id, u => new { u.Id, u.FullName, u.Phone, role = u.Role.ToString(), u.IsActive, u.CreatedAt });
            object Group(string kind, string key, IEnumerable<Guid> ids) => new { kind, key, users = ids.Distinct().Where(users.ContainsKey).Select(i => users[i]) };
            var byDevice = events.Where(e => e.DeviceId != null).GroupBy(e => e.DeviceId!).Where(g => g.Select(x => x.UserId).Distinct().Count() > 1)
                .Select(g => Group("device", g.Key[..Math.Min(8, g.Key.Length)] + "…", g.Select(x => x.UserId)));
            var byIp = events.Where(e => e.Ip != null).GroupBy(e => e.Ip!).Where(g => g.Select(x => x.UserId).Distinct().Count() > 2)
                .Select(g => Group("ip", g.Key, g.Select(x => x.UserId)));
            var groups = byDevice.Concat(byIp).ToList();
            return page == null ? groups.Take(100) : groups.PageList(http, page, pageSize);
        });

        admin.MapGet("/content", async (AppDb db) => await db.ContentPages.OrderBy(p => p.Key).ToListAsync());
        admin.MapPut("/content/{key}", async (string key, ContentReq r, AppDb db, AuditService audit) =>
        {
            var p = await db.ContentPages.FindAsync(key);
            if (p == null) { p = new ContentPage { Key = key }; db.ContentPages.Add(p); }
            p.TitleAr = r.TitleAr; p.TitleEn = r.TitleEn; p.BodyAr = r.BodyAr; p.BodyEn = r.BodyEn; p.UpdatedAt = DateTime.UtcNow;
            audit.Log("content.update", "ContentPage", key);
            await db.SaveChangesAsync();
            return Results.Ok(p);
        });
        admin.MapGet("/faq", async (AppDb db) => await db.Faq.OrderBy(f => f.Audience).ThenBy(f => f.Order).ToListAsync());
        admin.MapPost("/faq", async (FaqReq r, AppDb db) => { var f = new FaqItem(); Apply(f, r); db.Faq.Add(f); await db.SaveChangesAsync(); return Results.Ok(f); });
        admin.MapPut("/faq/{id:int}", async (int id, FaqReq r, AppDb db) =>
        {
            var f = await db.Faq.FindAsync(id);
            if (f == null) return Results.NotFound();
            Apply(f, r); await db.SaveChangesAsync(); return Results.Ok(f);
        });
        admin.MapDelete("/faq/{id:int}", async (int id, AppDb db) => { await db.Faq.Where(f => f.Id == id).ExecuteDeleteAsync(); return Results.Ok(); });

        admin.MapGet("/staff", async (AppDb db) => new
        {
            sections = StaffPermissionMiddleware.Sections,
            staff = await db.Users.Where(u => u.Role == UserRole.Admin && u.DeletedAt == null).OrderBy(u => u.CreatedAt)
                .Select(u => new { u.Id, u.FullName, u.Phone, u.IsActive, permissions = u.StaffPermissions }).ToListAsync(),
        });
        admin.MapPut("/users/{id:guid}/permissions", async (Guid id, PermissionsReq r, ClaimsPrincipal p, AppDb db, AuditService audit) =>
        {
            var u = await db.Users.FirstOrDefaultAsync(x => x.Id == id && x.Role == UserRole.Admin);
            if (u == null) return Results.NotFound();
            var list = r.Sections?.Where(StaffPermissionMiddleware.Sections.Contains).Distinct().ToArray();
            // Never lock the platform out: at least one super admin must remain.
            if (list != null && u.StaffPermissions == null && !await db.Users.AnyAsync(x => x.Id != id && x.Role == UserRole.Admin && x.IsActive && x.StaffPermissions == null))
                return Results.BadRequest(new { error = "last_super_admin" });
            u.StaffPermissions = list == null ? null : string.Join(',', list);
            audit.Log("staff.permissions", "User", id, u.StaffPermissions ?? "super admin");
            await db.SaveChangesAsync();
            return Results.Ok(new { u.Id, permissions = u.StaffPermissions });
        });
    }

    public static async Task<(decimal ServiceFee, decimal Vat, decimal Total)> PriceWithCoupon(AppDb db, PricingService pricing, Quote q, decimal discount, CouponFunding funding)
    {
        var fee = await pricing.Setting("serviceFeePercent", 10);
        var vat = await pricing.Setting("vatPercent", 15);
        var r = BookingPricing.Calculate(q.Subtotal, fee, vat, q.Deposit, discount, funding, 0);
        return (r.ServiceFee, r.Vat, r.Total);
    }

    static void Apply(MessageTemplate t, TemplateReq r)
    {
        t.Name = (r.Name ?? "").Trim() is { Length: > 0 } n ? n[..Math.Min(n.Length, 60)] : r.Trigger.ToString();
        t.Trigger = r.Trigger; t.Body = r.Body.Trim()[..Math.Min(r.Body.Trim().Length, 2000)]; t.IsActive = r.IsActive;
        t.PropertyIds = r.PropertyIds is { Count: > 0 } ids ? ids.Distinct().ToList() : r.PropertyId is { } one ? [one] : [];
        t.PropertyId = t.PropertyIds.Count == 1 ? t.PropertyIds[0] : null;
        t.OffsetDays = Math.Clamp(r.OffsetDays, -14, 14);
        t.SendTime = r.SendTime is { Length: 5 } st && TimeOnly.TryParseExact(st, "HH:mm", out _) ? st : null;
        t.UpdatedAt = DateTime.UtcNow;
    }

    static void Apply(Coupon c, CouponReq r, string code)
    {
        c.Code = code; c.Kind = r.Kind; c.Value = r.Value; c.MaxDiscount = r.MaxDiscount; c.MinSubtotal = r.MinSubtotal; c.FundedBy = r.FundedBy;
        c.PropertyId = r.PropertyId; c.StartsAt = r.StartsAt; c.EndsAt = r.EndsAt; c.MaxUses = r.MaxUses; c.MaxUsesPerUser = Math.Max(1, r.MaxUsesPerUser);
        c.IsActive = r.IsActive; c.Note = r.Note;
    }

    static void Apply(FaqItem f, FaqReq r)
    {
        f.QuestionAr = r.QuestionAr; f.QuestionEn = r.QuestionEn; f.AnswerAr = r.AnswerAr; f.AnswerEn = r.AnswerEn;
        f.Audience = r.Audience is "host" or "provider" ? r.Audience : "guest"; f.Order = r.Order;
    }
}

/// <summary>ZATCA (Fatoora) phase-1 QR: TLV of seller, VAT number, time, total with VAT, VAT — base64 encoded.</summary>
public static class Zatca
{
    public static string Tlv(string seller, string vatNumber, DateTime issuedUtc, decimal totalWithVat, decimal vat)
    {
        using var ms = new MemoryStream();
        void Add(byte tag, string value)
        {
            var bytes = Encoding.UTF8.GetBytes(value);
            ms.WriteByte(tag); ms.WriteByte((byte)bytes.Length); ms.Write(bytes);
        }
        Add(1, seller); Add(2, vatNumber); Add(3, DateTime.SpecifyKind(issuedUtc, DateTimeKind.Utc).ToString("yyyy-MM-dd'T'HH:mm:ss'Z'"));
        Add(4, totalWithVat.ToString("0.00", CultureInfo.InvariantCulture)); Add(5, vat.ToString("0.00", CultureInfo.InvariantCulture));
        return Convert.ToBase64String(ms.ToArray());
    }

    public static string QrSvg(string text)
    {
        using var gen = new QRCoder.QRCodeGenerator();
        using var data = gen.CreateQrCode(text, QRCoder.QRCodeGenerator.ECCLevel.M);
        return new QRCoder.SvgQRCode(data).GetGraphic(4);
    }
}
