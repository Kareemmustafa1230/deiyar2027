using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using MyProject.API.Data;
using MyProject.API.Services;
using NetTopologySuite.Geometries;

namespace MyProject.API.Endpoints;

public record PropertyReq(
    string Title, string Description, int CityId, int DistrictId, string Address, double Lat, double Lng,
    int TypeId, Direction Direction, int Area, int Rooms, int MasterRooms, int SingleBeds, int DoubleBeds, int Bathrooms,
    int Pools, int Capacity, decimal PricePerNight, int DiscountPercent, decimal? Deposit, bool FreeCancellation,
    string CancellationPolicy, string CheckInTime, string CheckOutTime, string? VideoUrl, List<string> Images, List<int> LookupIds,
    string? PermitNumber = null, int? CancellationPolicyId = null, List<PropertyDocReq>? Documents = null,
    string? TourismLicense = null, DateOnly? TourismLicenseExpiry = null,
    // Same order as Images: the room each photo shows (null or unknown = not sorted).
    List<string?>? ImageRooms = null);
public record PropertyDocReq(PropertyDocumentKind Kind, Guid FileId, string? Note);
public record GuestRateReq(int Score, string Comment);
/// <summary>Applies to every night from From to To (inclusive), optionally only on the given weekdays (0 = Sunday).</summary>
/// <summary>Seven entries, Sunday..Saturday; null = use the base price that day.</summary>
public record WeekdayPricesReq(List<decimal?> Prices);
public record SeasonReq(string Name, DateOnly From, DateOnly To, decimal Price, List<int>? Weekdays);
public record DiscountRuleReq(string Name, decimal Percent, string StartTime, string? EndTime, int DaysAhead, List<int>? Weekdays, bool IsActive);
public record CalendarReq(DateOnly From, DateOnly To, decimal? Price, bool ResetPrice, bool? Blocked, List<int>? Weekdays);

public record ServiceBookingReq(Guid ServiceId, Guid PropertyId, DateTime ScheduledAt, string? Notes);
public record RateReq(int Rating, string? Comment);
public record ReplyReq(string Reply);

public static class HostEndpoints
{
    static void Apply(Property x, PropertyReq r, List<Lookup> lookups)
    {
        x.Title = r.Title; x.Description = r.Description; x.CityId = r.CityId; x.DistrictId = r.DistrictId; x.Address = r.Address;
        x.Lat = r.Lat; x.Lng = r.Lng; x.Location = new Point(r.Lng, r.Lat) { SRID = 4326 };
        x.TypeId = r.TypeId; x.Direction = r.Direction; x.Area = r.Area; x.Rooms = r.Rooms; x.MasterRooms = r.MasterRooms;
        x.SingleBeds = r.SingleBeds; x.DoubleBeds = r.DoubleBeds; x.Bathrooms = r.Bathrooms; x.Pools = r.Pools; x.Capacity = r.Capacity;
        x.PricePerNight = r.PricePerNight; x.DiscountPercent = Math.Clamp(r.DiscountPercent, 0, 90); x.Deposit = r.Deposit;
        x.FreeCancellation = r.FreeCancellation; x.CancellationPolicy = r.CancellationPolicy;
        x.CheckInTime = r.CheckInTime; x.CheckOutTime = r.CheckOutTime; x.VideoUrl = r.VideoUrl;
        x.Lookups = lookups;
        x.Images = r.Images.Select((u, i) => new PropertyImage
        {
            Url = u, Order = i,
            Room = r.ImageRooms?.ElementAtOrDefault(i) is { } room && PropertyImage.Rooms.Contains(room) ? room : null,
        }).ToList();
        x.PermitNumber = r.PermitNumber?.Trim();
        x.CancellationPolicyId = r.CancellationPolicyId;
        if (r.TourismLicense != null) { x.TourismLicense = r.TourismLicense.Trim() is { Length: > 0 } t ? t : null; x.TourismLicenseExpiry = r.TourismLicenseExpiry; }
    }

    /// <summary>Server-side submission checks: images, permit document and a valid policy (UI checks are only a convenience).</summary>
    static async Task<string?> Validate(PropertyReq r, Guid host, AppDb db, PricingService pricing, PrivateFiles files)
    {
        if (string.IsNullOrWhiteSpace(r.Title)) return "title_required";
        if (r.Images.Count < (int)await pricing.Setting("minPropertyImages", 1)) return "not_enough_images";
        var docs = r.Documents ?? [];
        if (await BookingOps.Flag(db, "requirePropertyPermit") && !docs.Any(d => d.Kind == PropertyDocumentKind.Permit)) return "permit_required";
        if (await BookingOps.Flag(db, "requireTourismLicense") && string.IsNullOrWhiteSpace(r.TourismLicense)) return "tourism_license_required";
        if (!await files.OwnsAll(docs.Select(d => d.FileId), host)) return "invalid_files";
        if (r.CancellationPolicyId is { } pid && !await db.CancellationPolicies.AnyAsync(c => c.Id == pid && c.IsActive)) return "invalid_policy";
        return null;
    }

    static async Task NotifyAdmins(AppDb db, Notifier notify, string title, Property x)
    {
        foreach (var admin in await db.Users.Where(u => u.Role == UserRole.Admin && u.IsActive).Select(u => u.Id).ToListAsync())
            await notify.Send(admin, title, $"{x.Title} ({x.Code})", "property", $"/admin/properties?id={x.Id}");
    }

    public static void MapHost(this WebApplication app)
    {
        // Unit owners only: the platform owner manages listings from /api/admin, never through the host panel.
        var g = app.MapGroup("/api/host").RequireAuthorization(pol => pol.RequireRole("Host"));

        g.MapGet("/dashboard", async (ClaimsPrincipal p, AppDb db) =>
        {
            var uid = p.UserId();
            var today = DateOnly.FromDateTime(DateTime.UtcNow);
            var bookings = db.Bookings.Where(b => b.Property!.HostId == uid && b.Status != BookingStatus.Cancelled);
            var monthStart = new DateOnly(today.Year, today.Month, 1);
            var yearStart = new DateOnly(today.Year, 1, 1);
            var props = db.Properties.Where(x => x.HostId == uid);
            var since = monthStart.AddMonths(-11);
            var monthly = await bookings.Where(b => b.CheckIn >= since)
                .GroupBy(b => new { b.CheckIn.Year, b.CheckIn.Month })
                .Select(g => new { g.Key.Year, g.Key.Month, revenue = g.Sum(b => b.Subtotal), count = g.Count() }).ToListAsync();

            return new
            {
                properties = await props.CountAsync(),
                pending = await props.CountAsync(x => x.Status == PropertyStatus.Pending),
                current = await bookings.CountAsync(b => b.CheckIn <= today && b.CheckOut > today),
                upcoming = await bookings.CountAsync(b => b.CheckIn > today),
                monthRevenue = await bookings.Where(b => b.CheckIn >= monthStart).SumAsync(b => (decimal?)b.Subtotal) ?? 0,
                yearRevenue = await bookings.Where(b => b.CheckIn >= yearStart).SumAsync(b => (decimal?)b.Subtotal) ?? 0,
                rating = await props.Where(x => x.ReviewsCount > 0).AverageAsync(x => (double?)x.Rating) ?? 0,
                reviews = await props.SumAsync(x => x.ReviewsCount),
                monthly = Enumerable.Range(0, 12).Select(i => since.AddMonths(i)).Select(d => new
                {
                    month = $"{d.Year}-{d.Month:00}",
                    revenue = monthly.FirstOrDefault(m => m.Year == d.Year && m.Month == d.Month)?.revenue ?? 0,
                    count = monthly.FirstOrDefault(m => m.Year == d.Year && m.Month == d.Month)?.count ?? 0,
                }),
                next = (await bookings.Where(b => b.CheckIn >= today).WithDetails().OrderBy(b => b.CheckIn).Take(5).ToListAsync()).Select(GuestEndpoints.BookingView),
                notifications = await db.Notifications.Where(n => n.UserId == uid).OrderByDescending(n => n.CreatedAt).Take(5).ToListAsync(),
            };
        });

        g.MapGet("/properties", async (HttpContext http, int? page, int? pageSize, ClaimsPrincipal p, AppDb db) =>
            await (await db.Properties.Where(x => x.HostId == p.UserId()).OrderByDescending(x => x.CreatedAt).Select(Map.Card).Page(http, page, pageSize)).ToListAsync());

        // What a listing needs before it can be submitted (set by the admin).
        g.MapGet("/requirements", async (AppDb db, PricingService pricing) => new
        {
            minImages = (int)await pricing.Setting("minPropertyImages", 1),
            permitRequired = await BookingOps.Flag(db, "requirePropertyPermit"),
            tourismLicenseRequired = await BookingOps.Flag(db, "requireTourismLicense"),
            policies = await db.CancellationPolicies.Where(x => x.IsActive).OrderBy(x => x.SortOrder).ThenBy(x => x.NameAr)
                .Select(x => new { x.Id, x.NameAr, x.NameEn, x.Description, x.IsDefault, x.DeadlineHour, x.GuestCanCancel, x.Recommendation, rules = x.Rules.OrderBy(r => r.CancelledBy).ThenByDescending(r => r.MinHoursBeforeCheckIn).ToList() }).ToListAsync(),
        });

        // ---- Unit calendar: nightly prices and closed nights ----
        g.MapGet("/properties/{id:guid}/calendar", async (Guid id, DateOnly from, DateOnly to, ClaimsPrincipal p, AppDb db, PricingService pricing) =>
        {
            var x = await db.Properties.FirstOrDefaultAsync(x => x.Id == id && x.HostId == p.UserId());
            if (x == null) return Results.NotFound();
            if (to < from || to.DayNumber - from.DayNumber > 120) return Results.BadRequest(new { error = "invalid_range" });
            var blocked = (await db.PropertyDays.Where(d => d.PropertyId == id && d.Date >= from && d.Date <= to && d.Blocked).Select(d => d.Date).ToListAsync()).ToHashSet();
            // Nights taken on other platforms (imported iCal feeds) show as closed.
            foreach (var e in await db.ExternalBlocks.Where(e => e.PropertyId == id && e.From <= to && e.To > from).ToListAsync())
                for (var d = e.From; d < e.To; d = d.AddDays(1)) blocked.Add(d);
            var nights = await pricing.NightsAsync(x, from, to.AddDays(1));
            var stays = await db.Bookings.Where(b => b.PropertyId == id && b.Status != BookingStatus.Cancelled && b.CheckIn <= to && b.CheckOut > from)
                .Select(b => new { b.Id, b.Code, b.CheckIn, b.CheckOut, b.Status, guest = b.Guest!.FullName }).ToListAsync();
            return Results.Ok(new
            {
                x.Id, x.Title, basePrice = x.PricePerNight, x.DiscountPercent, effectivePrice = x.EffectivePrice,
                // Lets the page show, for any night, what the guest pays, the platform's share and the host's net.
                fees = new
                {
                    serviceFeePercent = await pricing.Setting("serviceFeePercent", 5),
                    vatPercent = await pricing.Setting("vatPercent", 15),
                    hostCommissionPercent = await pricing.Setting("hostCommissionPercent", 0),
                },
                days = nights.Select(n =>
                {
                    var stay = stays.FirstOrDefault(b => b.CheckIn <= n.Date && b.CheckOut > n.Date);
                    return new
                    {
                        date = n.Date, price = n.Price, beforeDiscount = n.BeforeDiscount, source = n.Source, custom = n.Source == "custom", season = n.Season,
                        discountPercent = n.DiscountPercent, discount = n.Discount, blocked = blocked.Contains(n.Date),
                        booking = stay == null ? null : new { stay.Id, stay.Code, stay.Status, stay.guest, first = stay.CheckIn == n.Date },
                    };
                }),
            });
        });

        // ---- Standing weekday prices (e.g. weekends dearer), applied every week ----
        g.MapGet("/properties/{id:guid}/weekday-prices", async (Guid id, ClaimsPrincipal p, AppDb db) =>
        {
            var x = await db.Properties.FirstOrDefaultAsync(x => x.Id == id && x.HostId == p.UserId());
            if (x == null) return Results.NotFound();
            var map = await db.WeekdayPrices.Where(w => w.PropertyId == id).ToDictionaryAsync(w => w.Weekday, w => w.Price);
            return Results.Ok(new { basePrice = x.EffectivePrice, prices = Enumerable.Range(0, 7).Select(d => map.TryGetValue(d, out var v) ? (decimal?)v : null) });
        });

        g.MapPut("/properties/{id:guid}/weekday-prices", async (Guid id, WeekdayPricesReq r, ClaimsPrincipal p, AppDb db) =>
        {
            if (!await db.Properties.AnyAsync(x => x.Id == id && x.HostId == p.UserId())) return Results.NotFound();
            if (r.Prices is not { Count: 7 } || r.Prices.Any(v => v is <= 0 or > 1_000_000)) return Results.BadRequest(new { error = "invalid_price" });
            await db.WeekdayPrices.Where(w => w.PropertyId == id).ExecuteDeleteAsync();
            for (var d = 0; d < 7; d++)
                if (r.Prices[d] is { } v) db.WeekdayPrices.Add(new PropertyWeekdayPrice { PropertyId = id, Weekday = d, Price = Math.Round(v, 2) });
            await db.SaveChangesAsync();
            return Results.Ok();
        });

        // ---- Seasons (named periods with their own nightly price) ----
        g.MapGet("/properties/{id:guid}/seasons", async (Guid id, ClaimsPrincipal p, AppDb db) =>
            await db.Properties.AnyAsync(x => x.Id == id && x.HostId == p.UserId())
                ? Results.Ok(await db.PropertySeasons.Where(s => s.PropertyId == id).OrderBy(s => s.From).ToListAsync()) : Results.NotFound());

        async Task<IResult> SaveSeason(Guid id, int? sid, SeasonReq r, ClaimsPrincipal p, AppDb db)
        {
            if (!await db.Properties.AnyAsync(x => x.Id == id && x.HostId == p.UserId())) return Results.NotFound();
            if (string.IsNullOrWhiteSpace(r.Name)) return Results.BadRequest(new { error = "name_required" });
            if (r.To < r.From || r.To.DayNumber - r.From.DayNumber > 366) return Results.BadRequest(new { error = "invalid_range" });
            if (r.Price <= 0 || r.Price > 1_000_000) return Results.BadRequest(new { error = "invalid_price" });
            var season = sid == null ? new PropertySeason { PropertyId = id } : await db.PropertySeasons.FirstOrDefaultAsync(s => s.Id == sid && s.PropertyId == id);
            if (season == null) return Results.NotFound();
            season.Name = r.Name.Trim(); season.From = r.From; season.To = r.To; season.Price = Math.Round(r.Price, 2);
            season.Weekdays = (r.Weekdays ?? []).Where(d => d is >= 0 and <= 6).Distinct().ToList();
            if (sid == null) db.PropertySeasons.Add(season);
            await db.SaveChangesAsync();
            return Results.Ok(season);
        }
        g.MapPost("/properties/{id:guid}/seasons", (Guid id, SeasonReq r, ClaimsPrincipal p, AppDb db) => SaveSeason(id, null, r, p, db));
        g.MapPut("/properties/{id:guid}/seasons/{sid:int}", (Guid id, int sid, SeasonReq r, ClaimsPrincipal p, AppDb db) => SaveSeason(id, sid, r, p, db));
        g.MapDelete("/properties/{id:guid}/seasons/{sid:int}", async (Guid id, int sid, ClaimsPrincipal p, AppDb db) =>
        {
            var n = await db.PropertySeasons.Where(s => s.Id == sid && s.PropertyId == id && db.Properties.Any(x => x.Id == id && x.HostId == p.UserId())).ExecuteDeleteAsync();
            return n == 0 ? Results.NotFound() : Results.Ok();
        });

        // ---- Automatic daily discounts ----
        g.MapGet("/properties/{id:guid}/discounts", async (Guid id, ClaimsPrincipal p, AppDb db) =>
            await db.Properties.AnyAsync(x => x.Id == id && x.HostId == p.UserId())
                ? Results.Ok(await db.DiscountRules.Where(r => r.PropertyId == id).OrderBy(r => r.StartTime).ToListAsync()) : Results.NotFound());

        async Task<IResult> SaveRule(Guid id, int? rid, DiscountRuleReq r, ClaimsPrincipal p, AppDb db)
        {
            if (!await db.Properties.AnyAsync(x => x.Id == id && x.HostId == p.UserId())) return Results.NotFound();
            if (r.Percent is < 1 or > 90) return Results.BadRequest(new { error = "invalid_percent" });
            if (!TimeOnly.TryParse(r.StartTime, out var st) || (r.EndTime is { Length: > 0 } e && (!TimeOnly.TryParse(e, out var et) || et <= st)))
                return Results.BadRequest(new { error = "invalid_time" });
            if (r.DaysAhead is < 0 or > 7) return Results.BadRequest(new { error = "invalid_range" });
            var rule = rid == null ? new PropertyDiscountRule { PropertyId = id } : await db.DiscountRules.FirstOrDefaultAsync(x => x.Id == rid && x.PropertyId == id);
            if (rule == null) return Results.NotFound();
            rule.Name = string.IsNullOrWhiteSpace(r.Name) ? "خصم اللحظة الأخيرة" : r.Name.Trim();
            rule.Percent = Math.Round(r.Percent, 1); rule.StartTime = st.ToString("HH:mm");
            rule.EndTime = r.EndTime is { Length: > 0 } e2 ? TimeOnly.Parse(e2).ToString("HH:mm") : null;
            rule.DaysAhead = r.DaysAhead; rule.IsActive = r.IsActive;
            rule.Weekdays = (r.Weekdays ?? []).Where(d => d is >= 0 and <= 6).Distinct().ToList();
            if (rid == null) db.DiscountRules.Add(rule);
            await db.SaveChangesAsync();
            return Results.Ok(rule);
        }
        g.MapPost("/properties/{id:guid}/discounts", (Guid id, DiscountRuleReq r, ClaimsPrincipal p, AppDb db) => SaveRule(id, null, r, p, db));
        g.MapPut("/properties/{id:guid}/discounts/{rid:int}", (Guid id, int rid, DiscountRuleReq r, ClaimsPrincipal p, AppDb db) => SaveRule(id, rid, r, p, db));
        g.MapDelete("/properties/{id:guid}/discounts/{rid:int}", async (Guid id, int rid, ClaimsPrincipal p, AppDb db) =>
        {
            var n = await db.DiscountRules.Where(r => r.Id == rid && r.PropertyId == id && db.Properties.Any(x => x.Id == id && x.HostId == p.UserId())).ExecuteDeleteAsync();
            return n == 0 ? Results.NotFound() : Results.Ok();
        });

        g.MapPut("/properties/{id:guid}/calendar", async (Guid id, CalendarReq r, ClaimsPrincipal p, AppDb db) =>
        {
            var x = await db.Properties.FirstOrDefaultAsync(x => x.Id == id && x.HostId == p.UserId());
            if (x == null) return Results.NotFound();
            var today = DateOnly.FromDateTime(DateTime.UtcNow.AddHours(3));
            if (r.To < r.From || r.To.DayNumber - r.From.DayNumber > 366 || r.To < today) return Results.BadRequest(new { error = "invalid_range" });
            if (r.Price is { } pr && (pr <= 0 || pr > 1_000_000)) return Results.BadRequest(new { error = "invalid_price" });
            var from = r.From < today ? today : r.From;
            var existing = await db.PropertyDays.Where(d => d.PropertyId == id && d.Date >= from && d.Date <= r.To).ToDictionaryAsync(d => d.Date);
            var bookedNights = new HashSet<DateOnly>();
            if (r.Blocked == true)
                foreach (var b in await db.Bookings.Where(b => b.PropertyId == id && b.Status != BookingStatus.Cancelled && b.CheckIn <= r.To && b.CheckOut > from).ToListAsync())
                    for (var d = b.CheckIn; d < b.CheckOut; d = d.AddDays(1)) bookedNights.Add(d);
            int changed = 0, skipped = 0;
            for (var d = from; d <= r.To; d = d.AddDays(1))
            {
                if (r.Weekdays is { Count: > 0 } w && !w.Contains((int)d.DayOfWeek)) continue;
                // A night that is already booked cannot be closed (cancel the booking instead).
                if (r.Blocked == true && bookedNights.Contains(d)) { skipped++; continue; }
                if (!existing.TryGetValue(d, out var day)) { day = new PropertyDay { PropertyId = id, Date = d }; db.PropertyDays.Add(day); existing[d] = day; }
                if (r.ResetPrice) day.Price = null; else if (r.Price is { } price) day.Price = Math.Round(price, 2);
                if (r.Blocked is { } bl) day.Blocked = bl;
                if (day.Price == null && !day.Blocked) db.PropertyDays.Remove(day);
                changed++;
            }
            await db.SaveChangesAsync();
            return Results.Ok(new { changed, skipped });
        });

        g.MapGet("/properties/review-status", async (ClaimsPrincipal p, AppDb db) =>
            await db.Properties.Where(x => x.HostId == p.UserId()).Select(x => new { x.Id, x.Status, x.ReviewReason, x.ReviewedAt, x.HiddenByHost, docs = x.Documents.Count }).ToListAsync());

        g.MapGet("/properties/{id:guid}", async (Guid id, ClaimsPrincipal p, AppDb db, PrivateFiles files) =>
        {
            var x = await db.Properties.Include(x => x.Images).Include(x => x.Lookups).Include(x => x.Documents).FirstOrDefaultAsync(x => x.Id == id && x.HostId == p.UserId());
            if (x == null) return Results.NotFound();
            return Results.Ok(new
            {
                x.Id, x.Code, x.Title, x.Description, x.CityId, x.DistrictId, x.Address, x.Lat, x.Lng, x.TypeId, x.Direction, x.Area,
                x.Rooms, x.MasterRooms, x.SingleBeds, x.DoubleBeds, x.Bathrooms, x.Pools, x.Capacity, x.PricePerNight, x.DiscountPercent,
                x.Deposit, x.FreeCancellation, x.CancellationPolicy, x.CheckInTime, x.CheckOutTime, x.VideoUrl, x.Status,
                images = x.Images.OrderBy(i => i.Order).Select(i => i.Url), imageRooms = x.Images.OrderBy(i => i.Order).Select(i => i.Room), lookupIds = x.Lookups.Select(l => l.Id),
                x.PermitNumber, x.CancellationPolicyId, x.ReviewReason,
                documents = (await files.Views(x.Documents.Select(d => d.FileId))).Select(f => new { kind = x.Documents.First(d => d.FileId == f.Id).Kind, fileId = f.Id, file = f }),
            });
        });

        g.MapPost("/properties", async (PropertyReq r, ClaimsPrincipal p, AppDb db, Notifier notify, PricingService pricing, PrivateFiles files) =>
        {
            if (await Validate(r, p.UserId(), db, pricing, files) is { } err) return Results.BadRequest(new { error = err });
            var x = new Property { HostId = p.UserId(), Code = $"DY{Random.Shared.Next(10000, 99999)}", Status = PropertyStatus.Pending, SubmittedAt = DateTime.UtcNow };
            Apply(x, r, await db.Lookups.Where(l => r.LookupIds.Contains(l.Id)).ToListAsync());
            x.Documents = (r.Documents ?? []).Select(d => new PropertyDocument { Kind = d.Kind, FileId = d.FileId, Note = d.Note }).ToList();
            db.Properties.Add(x);
            await db.SaveChangesAsync();
            await NotifyAdmins(db, notify, "وحدة جديدة بانتظار المراجعة", x);
            return Results.Ok(new { x.Id, x.Code });
        });

        g.MapPut("/properties/{id:guid}", async (Guid id, PropertyReq r, ClaimsPrincipal p, AppDb db, Notifier notify, PricingService pricing, PrivateFiles files, AuditService audit) =>
        {
            var x = await db.Properties.Include(x => x.Images).Include(x => x.Lookups).Include(x => x.Documents).FirstOrDefaultAsync(x => x.Id == id && x.HostId == p.UserId());
            if (x == null) return Results.NotFound();
            if (await Validate(r with { TourismLicense = r.TourismLicense ?? x.TourismLicense }, p.UserId(), db, pricing, files) is { } err) return Results.BadRequest(new { error = err });
            var oldPrice = x.EffectivePrice;
            // Changes to what the admin verified (photos, documents, location, identity of the unit) send it back to review.
            var material = x.Title != r.Title || x.Address != r.Address || x.TypeId != r.TypeId || x.CityId != r.CityId || x.DistrictId != r.DistrictId
                || Math.Abs(x.Lat - r.Lat) > 0.0005 || Math.Abs(x.Lng - r.Lng) > 0.0005 || (x.PermitNumber ?? "") != (r.PermitNumber ?? "").Trim()
                || !x.Images.Select(i => i.Url).OrderBy(u => u).SequenceEqual(r.Images.OrderBy(u => u)) // reordering alone is not material
                || !x.Documents.Select(d => d.FileId).OrderBy(g => g).SequenceEqual((r.Documents ?? []).Select(d => d.FileId).OrderBy(g => g));
            db.PropertyImages.RemoveRange(x.Images);
            var keep = (r.Documents ?? []).Select(d => d.FileId).ToHashSet();
            db.PropertyDocuments.RemoveRange(x.Documents.Where(d => !keep.Contains(d.FileId)));
            foreach (var d in (r.Documents ?? []).Where(d => !x.Documents.Any(o => o.FileId == d.FileId)))
                x.Documents.Add(new PropertyDocument { Kind = d.Kind, FileId = d.FileId, Note = d.Note });
            Apply(x, r, await db.Lookups.Where(l => r.LookupIds.Contains(l.Id)).ToListAsync());
            var resubmit = x.Status == PropertyStatus.Rejected || (material && x.Status is PropertyStatus.Approved || material && x.Status is PropertyStatus.Hidden && x.HiddenByHost);
            if (resubmit)
            {
                audit.Log("property.resubmit", "property", id, x.Status == PropertyStatus.Rejected ? "أعاد المالك الإرسال بعد الرفض" : "تعديل جوهري: عادت للمراجعة");
                x.Status = PropertyStatus.Pending; x.SubmittedAt = DateTime.UtcNow; x.HiddenByHost = false;
            }
            await db.SaveChangesAsync();
            if (resubmit) await NotifyAdmins(db, notify, "وحدة معدّلة بانتظار المراجعة", x);
            // Price-drop alert for everyone who saved this place.
            if (x.Status == PropertyStatus.Approved && x.EffectivePrice < oldPrice)
                foreach (var fan in await db.Favorites.Where(f => f.PropertyId == id).Select(f => f.UserId).ToListAsync())
                    await notify.Send(fan, "نزل السعر 🔻", $"{x.Title} صار بـ {x.EffectivePrice:0} ر.س بدل {oldPrice:0} ر.س", "price", $"/property/{id}", external: false);
            return Results.Ok(new { x.Status });
        });

        g.MapPost("/properties/{id:guid}/toggle-hidden", async (Guid id, ClaimsPrincipal p, AppDb db) =>
        {
            var x = await db.Properties.FirstOrDefaultAsync(x => x.Id == id && x.HostId == p.UserId());
            if (x == null) return Results.NotFound();
            if (x.Status is PropertyStatus.Approved) { x.Status = PropertyStatus.Hidden; x.HiddenByHost = true; }
            else if (x.Status is PropertyStatus.Hidden && x.HiddenByHost) { x.Status = PropertyStatus.Approved; x.HiddenByHost = false; }
            else if (x.Status is PropertyStatus.Hidden) return Results.BadRequest(new { error = "hidden_by_admin" });
            else return Results.BadRequest(new { error = "not_approved" });
            await db.SaveChangesAsync();
            return Results.Ok(new { x.Status });
        });

        g.MapDelete("/properties/{id:guid}", async (Guid id, ClaimsPrincipal p, AppDb db) =>
        {
            var x = await db.Properties.FirstOrDefaultAsync(x => x.Id == id && x.HostId == p.UserId());
            if (x == null) return Results.NotFound();
            if (await db.Bookings.AnyAsync(b => b.PropertyId == id && b.Status == BookingStatus.Confirmed))
                return Results.Conflict(new { error = "has_active_bookings" });
            db.Properties.Remove(x);
            await db.SaveChangesAsync();
            return Results.Ok();
        });

        // The host's bookings. Without ?page the whole list comes back (pickers on other pages rely on that);
        // with ?page it is one page, filtered and sorted on the server, and X-Total-Count holds the full count.
        //   view=latest   newest bookings first      view=arrivals  active stays not over yet, soonest check-in first
        //   statuses=Confirmed,Refunded,...  (Refunded = cancelled with money back, Cancelled = without)
        //   from/to: stays overlapping that range      propertyId: one unit      q: guest name or booking code
        g.MapGet("/bookings", async (string? status, string? q, string? view, string? statuses, DateOnly? from, DateOnly? to, Guid? propertyId,
            int? page, int? pageSize, HttpContext http, ClaimsPrincipal p, AppDb db) =>
        {
            var hostId = p.UserId();
            var today = DateOnly.FromDateTime(DateTime.UtcNow);
            var list = db.Bookings.Where(b => b.Property!.HostId == hostId);
            list = status switch
            {
                "current" => list.Where(b => b.Status != BookingStatus.Cancelled && b.CheckIn <= today && b.CheckOut > today),
                "upcoming" => list.Where(b => b.Status != BookingStatus.Cancelled && b.CheckIn > today),
                "past" => list.Where(b => b.CheckOut <= today || b.Status == BookingStatus.Cancelled),
                _ => list,
            };
            if (!string.IsNullOrWhiteSpace(q))
            {
                var term = q.Trim();
                list = list.Where(b => EF.Functions.ILike(b.Guest!.FullName, $"%{term}%") || b.Code.Contains(term.ToUpper()));
            }
            if (propertyId is { } pid) list = list.Where(b => b.PropertyId == pid);
            if (from is { } f) list = list.Where(b => b.CheckOut >= f);
            if (to is { } t) list = list.Where(b => b.CheckIn <= t);
            var keys = (statuses ?? "").Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).ToHashSet();
            if (keys.Count > 0)
            {
                var plain = keys.Where(k => k is not ("Cancelled" or "Refunded")).Select(k => Enum.TryParse<BookingStatus>(k, out var v) ? v : (BookingStatus?)null)
                    .Where(v => v != null).Select(v => v!.Value).ToList();
                bool cancelled = keys.Contains("Cancelled"), refunded = keys.Contains("Refunded");
                list = list.Where(b => plain.Contains(b.Status)
                    || (cancelled && b.Status == BookingStatus.Cancelled && b.Refund <= 0)
                    || (refunded && b.Status == BookingStatus.Cancelled && b.Refund > 0));
            }
            if (view == "arrivals")
                list = list.Where(b => (b.Status == BookingStatus.PendingPayment || b.Status == BookingStatus.Confirmed || b.Status == BookingStatus.CheckedIn) && b.CheckOut >= today);

            var ordered = view switch
            {
                "latest" => list.OrderByDescending(b => b.CreatedAt).ThenBy(b => b.Id),
                "arrivals" => list.OrderBy(b => b.CheckIn).ThenBy(b => b.Id),
                _ => list.OrderByDescending(b => b.CheckIn).ThenBy(b => b.Id),
            };
            var rows = await (await ordered.Page(http, page, pageSize)).WithDetails().ToListAsync();
            var firsts = await HostBookings.FirstStays(db, hostId, rows.Select(b => b.GuestId));
            return rows.Select(b => GuestEndpoints.BookingView(b, null, firsts.Contains(b.Id)));
        });

        // One of the host's bookings (the mobile host app opens bookings one at a time).
        g.MapGet("/bookings/{id:guid}", async (Guid id, ClaimsPrincipal p, AppDb db) =>
        {
            var hostId = p.UserId();
            var b = await db.Bookings.Where(x => x.Id == id && x.Property!.HostId == hostId).WithDetails().FirstOrDefaultAsync();
            if (b == null) return Results.NotFound();
            var firsts = await HostBookings.FirstStays(db, hostId, [b.GuestId]);
            return Results.Ok(GuestEndpoints.BookingView(b, null, firsts.Contains(b.Id)));
        });

        // Numbers the bookings page shows above the list, worked out over all bookings rather than the loaded page.
        g.MapGet("/bookings/summary", async (ClaimsPrincipal p, AppDb db) =>
        {
            var hostId = p.UserId();
            var today = DateOnly.FromDateTime(DateTime.UtcNow);
            var upcoming = await db.Bookings
                .Where(b => b.Property!.HostId == hostId && b.CheckIn >= today
                    && (b.Status == BookingStatus.PendingPayment || b.Status == BookingStatus.Confirmed || b.Status == BookingStatus.CheckedIn))
                .Select(b => new { b.Id, b.GuestId }).ToListAsync();
            var firsts = await HostBookings.FirstStays(db, hostId, upcoming.Select(b => b.GuestId));
            // Guests in the middle of booking (dates held while they pay).
            var now = DateTime.UtcNow;
            var bookingNow = await db.Bookings.CountAsync(b => b.Property!.HostId == hostId && b.Status == BookingStatus.PendingPayment
                && (b.HoldExpiresAt == null || b.HoldExpiresAt > now));
            return new { newGuests = upcoming.Count(b => firsts.Contains(b.Id)), bookingNow };
        });

        g.MapPost("/bookings/{id:guid}/cancel", async (Guid id, CancelReq req, ClaimsPrincipal p, AppDb db, CancellationService cancellation, LedgerService ledger, Notifier notify, AuditService audit, PaymentService payments) =>
        {
            var b = await db.Bookings.Include(x => x.Property).FirstOrDefaultAsync(x => x.Id == id && x.Property!.HostId == p.UserId());
            if (b == null) return Results.NotFound();
            if (string.IsNullOrWhiteSpace(req.Reason)) return Results.BadRequest(new { error = "reason_required" });
            audit.Log("booking.host_cancel", "booking", id, $"إلغاء من المالك: {req.Reason}");
            return await BookingOps.Cancel(b, CancelledBy.Host, p.UserId(), req.Reason, db, cancellation, ledger, notify, payments);
        });

        // Rates the guest after the stay, or changes the rating within Reviews.EditDays of posting it.
        g.MapPost("/bookings/{id:guid}/rate-guest", async (Guid id, GuestRateReq req, ClaimsPrincipal p, AppDb db, Notifier notify) =>
        {
            var b = await db.Bookings.Include(x => x.Property).FirstOrDefaultAsync(x => x.Id == id && x.Property!.HostId == p.UserId());
            if (b == null) return Results.NotFound();
            if (b.Status is not (BookingStatus.Completed or BookingStatus.CheckedIn)) return Results.BadRequest(new { error = "not_completed" });
            var existing = await db.GuestRatings.FirstOrDefaultAsync(r => r.BookingId == id);
            var score = Math.Clamp(req.Score, 1, 5);
            var comment = req.Comment?.Trim() ?? "";
            if (existing != null)
            {
                if (existing.IsHidden) return Results.BadRequest(new { error = "review_hidden" });
                if (!Reviews.CanEdit(existing.CreatedAt)) return Results.BadRequest(new { error = "edit_window_closed" });
                existing.Score = score; existing.Comment = comment; existing.UpdatedAt = DateTime.UtcNow;
                await db.SaveChangesAsync();
                return Results.Ok(new { updated = true });
            }
            db.GuestRatings.Add(new GuestRating { BookingId = id, HostId = p.UserId(), GuestId = b.GuestId, Score = score, Comment = comment });
            await db.SaveChangesAsync();
            await notify.Send(b.GuestId, "قيّمك المضيف ⭐", $"أضاف مضيف {b.Property!.Title} تقييمه لك. يمكنك رؤيته من حجوزاتي أو حسابي.", "review", "/bookings");
            return Results.Ok(new { updated = false });
        });

        g.MapGet("/bookings/{id:guid}/guest-rating", async (Guid id, ClaimsPrincipal p, AppDb db) =>
            await db.GuestRatings.FirstOrDefaultAsync(r => r.BookingId == id && r.HostId == p.UserId()) is { } r
                ? Results.Ok(new { r.Score, r.Comment, r.CreatedAt, r.UpdatedAt, canEdit = !r.IsHidden && Reviews.CanEdit(r.CreatedAt), editableUntil = Reviews.EditableUntil(r.CreatedAt) })
                : Results.Ok((object?)null));

        // Handover: host confirms the guest received the unit, later marks the stay complete.
        g.MapPost("/bookings/{id:guid}/{action}", async (Guid id, string action, ClaimsPrincipal p, AppDb db, Notifier notify) =>
        {
            var b = await db.Bookings.Include(x => x.Property).FirstOrDefaultAsync(x => x.Id == id && x.Property!.HostId == p.UserId());
            if (b == null) return Results.NotFound();
            // The unit can't be handed over before the check-in date.
            if (action == "checkin" && b.CheckIn > Saudi.Today) return Results.BadRequest(new { error = "stay_not_started" });
            switch (action)
            {
                case "checkin" when b.Status == BookingStatus.Confirmed:
                    b.Status = BookingStatus.CheckedIn;
                    await notify.Send(b.GuestId, "تم استلام الوحدة", $"أهلًا بك في {b.Property!.Title}! نتمنى لك إقامة سعيدة.", "booking", "/bookings");
                    break;
                case "complete" when b.Status == BookingStatus.CheckedIn:
                    b.Status = BookingStatus.Completed;
                    await notify.Send(b.GuestId, "ما رأيك في إقامتك؟", $"قيّم {b.Property!.Title} وأخبرنا عن تجربتك", "review", "/bookings");
                    break;
                default: return Results.BadRequest(new { error = "invalid_transition" });
            }
            await db.SaveChangesAsync();
            return Results.Ok(new { b.Status });
        });

        g.MapGet("/reports", async (DateOnly? from, DateOnly? to, Guid? propertyId, ClaimsPrincipal p, AppDb db) =>
        {
            var uid = p.UserId();
            var start = from ?? DateOnly.FromDateTime(DateTime.UtcNow.AddMonths(-11)).AddDays(1 - DateTime.UtcNow.Day);
            var end = to ?? DateOnly.FromDateTime(DateTime.UtcNow.AddMonths(1));
            var props = await db.Properties.Where(x => x.HostId == uid && (propertyId == null || x.Id == propertyId)).Select(x => new { x.Id, x.Title, x.Code }).ToListAsync();
            var ids = props.Select(x => x.Id).ToList();
            var bookings = await db.Bookings.Where(b => ids.Contains(b.PropertyId) && b.Status != BookingStatus.Cancelled && b.CheckIn < end && b.CheckOut > start).ToListAsync();
            var services = await db.ServiceBookings.Include(s => s.Service).Where(s => ids.Contains(s.PropertyId) && s.ScheduledAt >= start.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc)
                && s.ScheduledAt < end.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc)
                && (s.Status == ServiceBookingStatus.Done || s.Status == ServiceBookingStatus.Confirmed)).ToListAsync();
            var days = end.DayNumber - start.DayNumber;

            return new
            {
                from = start, to = end,
                revenue = bookings.Sum(b => b.Subtotal),
                serviceDeductions = services.Sum(s => s.Price),
                net = bookings.Sum(b => b.Subtotal) - services.Sum(s => s.Price),
                bookings = bookings.Count,
                byProperty = props.Select(x =>
                {
                    var bs = bookings.Where(b => b.PropertyId == x.Id).ToList();
                    var nights = bs.Sum(b => Math.Min(b.CheckOut.DayNumber, end.DayNumber) - Math.Max(b.CheckIn.DayNumber, start.DayNumber));
                    return new
                    {
                        x.Id, x.Title, x.Code, revenue = bs.Sum(b => b.Subtotal), bookings = bs.Count, nights,
                        occupancy = days > 0 ? Math.Round(100.0 * nights / days, 1) : 0,
                        deductions = services.Where(s => s.PropertyId == x.Id).Sum(s => s.Price),
                    };
                }),
                monthly = bookings.GroupBy(b => $"{b.CheckIn.Year}-{b.CheckIn.Month:00}").OrderBy(g => g.Key)
                    .Select(g => new { month = g.Key, revenue = g.Sum(b => b.Subtotal), bookings = g.Count() }),
                deductions = services.Select(s => new { s.Id, s.Service!.Title, s.Price, s.ScheduledAt, s.PropertyId }),
            };
        });

        // filter: pos (8+), mid (6–7), neg (5 or less) out of 10.
        g.MapGet("/reviews", async (string? filter, HttpContext http, int? page, int? pageSize, ClaimsPrincipal p, AppDb db) =>
            await (await db.Reviews.Where(r => !r.IsHidden && db.Properties.Any(x => x.Id == r.PropertyId && x.HostId == p.UserId()))
                .Where(r => filter == "pos" ? r.Overall >= 8 : filter == "neg" ? r.Overall <= 5 : filter == "mid" ? r.Overall > 5 && r.Overall < 8 : true)
                .OrderByDescending(r => r.CreatedAt).Select(r => new
                {
                    r.Id, r.Overall, r.Comment, r.HostReply, r.CreatedAt, guest = r.Guest!.FullName,
                    property = db.Properties.Where(x => x.Id == r.PropertyId).Select(x => x.Title).FirstOrDefault(),
                }).Page(http, page, pageSize)).ToListAsync());

        g.MapPost("/reviews/{id:int}/reply", async (int id, ReplyReq req, ClaimsPrincipal p, AppDb db) =>
        {
            var r = await db.Reviews.FirstOrDefaultAsync(r => r.Id == id && db.Properties.Any(x => x.Id == r.PropertyId && x.HostId == p.UserId()));
            if (r == null) return Results.NotFound();
            r.HostReply = req.Reply;
            await db.SaveChangesAsync();
            return Results.Ok();
        });

        // ---- Service requests (cleaning, maintenance…) from providers ----
        // group: current (still in progress) or past (closed).
        g.MapGet("/service-bookings", async (string? group, HttpContext http, int? page, int? pageSize, ClaimsPrincipal p, AppDb db) =>
            await (await db.ServiceBookings.Where(s => s.HostId == p.UserId())
                .Where(s => group == "current" ? s.Status == ServiceBookingStatus.Pending || s.Status == ServiceBookingStatus.Accepted || s.Status == ServiceBookingStatus.Arrived || s.Status == ServiceBookingStatus.Done
                    : group == "past" ? s.Status == ServiceBookingStatus.Confirmed || s.Status == ServiceBookingStatus.Rejected || s.Status == ServiceBookingStatus.Cancelled : true).OrderByDescending(s => s.ScheduledAt).Select(s => new
            {
                s.Id, s.ScheduledAt, s.Price, s.Notes, s.ProviderNote, s.Status, s.Rating, s.Comment,
                service = new { s.Service!.Id, s.Service.Title, s.Service.ImageUrl },
                provider = new { s.Service.Provider!.Id, s.Service.Provider.FullName, s.Service.Provider.AvatarUrl, s.Service.Provider.Phone },
                property = new { s.Property!.Id, s.Property.Title },
            }).Page(http, page, pageSize)).ToListAsync());

        g.MapPost("/service-bookings", async (ServiceBookingReq req, ClaimsPrincipal p, AppDb db, Notifier notify) =>
        {
            var uid = p.UserId();
            var service = await db.Services.FindAsync(req.ServiceId);
            if (service == null || !await db.Properties.AnyAsync(x => x.Id == req.PropertyId && x.HostId == uid)) return Results.NotFound();
            var sb = new ServiceBooking { ServiceId = service.Id, HostId = uid, PropertyId = req.PropertyId, ScheduledAt = req.ScheduledAt.ToUniversalTime(), Notes = req.Notes, Price = service.Price };
            db.ServiceBookings.Add(sb);
            await db.SaveChangesAsync();
            await notify.Send(service.ProviderId, "طلب خدمة جديد", $"{service.Title} بتاريخ {sb.ScheduledAt:yyyy-MM-dd HH:mm}", "service", "/provider/bookings");
            return Results.Ok(new { sb.Id });
        });

        g.MapPost("/service-bookings/{id:guid}/cancel", async (Guid id, ClaimsPrincipal p, AppDb db, Notifier notify) =>
        {
            var sb = await db.ServiceBookings.Include(s => s.Service).FirstOrDefaultAsync(s => s.Id == id && s.HostId == p.UserId());
            if (sb == null) return Results.NotFound();
            if (sb.Status is not (ServiceBookingStatus.Pending or ServiceBookingStatus.Accepted)) return Results.BadRequest(new { error = "cannot_cancel" });
            sb.Status = ServiceBookingStatus.Cancelled;
            await db.SaveChangesAsync();
            await notify.Send(sb.Service!.ProviderId, "إلغاء طلب خدمة", $"تم إلغاء طلب {sb.Service.Title}", "service", "/provider/bookings");
            return Results.Ok();
        });

        g.MapPost("/service-bookings/{id:guid}/reschedule", async (Guid id, ServiceBookingReq req, ClaimsPrincipal p, AppDb db) =>
        {
            var sb = await db.ServiceBookings.FirstOrDefaultAsync(s => s.Id == id && s.HostId == p.UserId());
            if (sb == null) return Results.NotFound();
            if (sb.Status is not (ServiceBookingStatus.Pending or ServiceBookingStatus.Accepted)) return Results.BadRequest(new { error = "cannot_change" });
            sb.ScheduledAt = req.ScheduledAt.ToUniversalTime(); sb.Status = ServiceBookingStatus.Pending;
            await db.SaveChangesAsync();
            return Results.Ok();
        });

        // Host confirms the provider finished the job and rates it; the price is deducted from rental income.
        g.MapPost("/service-bookings/{id:guid}/confirm", async (Guid id, RateReq req, ClaimsPrincipal p, AppDb db) =>
        {
            var sb = await db.ServiceBookings.Include(s => s.Service).FirstOrDefaultAsync(s => s.Id == id && s.HostId == p.UserId());
            if (sb == null) return Results.NotFound();
            if (sb.Status != ServiceBookingStatus.Done) return Results.BadRequest(new { error = "not_done" });
            sb.Status = ServiceBookingStatus.Confirmed; sb.Rating = Math.Clamp(req.Rating, 1, 5); sb.Comment = req.Comment;
            await db.SaveChangesAsync();
            var svc = sb.Service!;
            var rated = db.ServiceBookings.Where(s => s.ServiceId == svc.Id && s.Rating != null);
            svc.ReviewsCount = await rated.CountAsync();
            svc.Rating = Math.Round(await rated.AverageAsync(s => (double)s.Rating!), 1);
            await db.SaveChangesAsync();
            return Results.Ok();
        });
    }
}
