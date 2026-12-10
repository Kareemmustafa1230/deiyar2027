using Microsoft.EntityFrameworkCore;
using MyProject.API.Data;
using MyProject.API.Services;
using System.Security.Claims;

namespace MyProject.API.Endpoints;

public record StatusReq(PropertyStatus Status, string? Reason);
public record BroadcastReq(string Title, string Body, UserRole? Role);
public record NameReq(string NameAr, string NameEn, string? Icon, string? ImageUrl, int? Min, int? Max, LookupKind? Kind, int? CityId);
public record OfferReq(string Kind, string Title, string Subtitle, string ImageUrl, string? Badge, string? Link, bool IsActive, int Order);
public record CreateUserReq(string FullName, string Phone, string? Email, UserRole Role);

public static class AdminEndpoints
{
    public static void MapAdmin(this WebApplication app)
    {
        var g = app.MapGroup("/api/admin").RequireAuthorization(pol => pol.RequireRole("Admin"));

        g.MapGet("/stats", async (AppDb db) =>
        {
            var since = DateOnly.FromDateTime(DateTime.UtcNow).AddMonths(-11);
            since = new DateOnly(since.Year, since.Month, 1);
            var active = db.Bookings.Where(b => b.Status != BookingStatus.Cancelled);
            var monthly = await active.Where(b => b.CheckIn >= since).GroupBy(b => new { b.CheckIn.Year, b.CheckIn.Month })
                .Select(g => new { g.Key.Year, g.Key.Month, gmv = g.Sum(b => b.Subtotal), fees = g.Sum(b => b.ServiceFee), count = g.Count() }).ToListAsync();
            return new
            {
                users = await db.Users.GroupBy(u => u.Role).Select(g => new { role = g.Key.ToString(), count = g.Count() }).ToListAsync(),
                properties = await db.Properties.GroupBy(p => p.Status).Select(g => new { status = g.Key.ToString(), count = g.Count() }).ToListAsync(),
                bookings = await active.CountAsync(),
                gmv = await active.SumAsync(b => (decimal?)b.Subtotal) ?? 0,
                fees = await active.SumAsync(b => (decimal?)b.ServiceFee) ?? 0,
                openTickets = await db.Tickets.CountAsync(t => t.Status == TicketStatus.Open),
                pendingServices = await db.ServiceBookings.CountAsync(s => s.Status == ServiceBookingStatus.Pending),
                monthly = Enumerable.Range(0, 12).Select(i => since.AddMonths(i)).Select(d =>
                {
                    var m = monthly.FirstOrDefault(x => x.Year == d.Year && x.Month == d.Month);
                    return new { month = $"{d.Year}-{d.Month:00}", gmv = m?.gmv ?? 0, fees = m?.fees ?? 0, count = m?.count ?? 0 };
                }),
                byCity = await db.Cities.Select(c => new { name = c.NameAr, nameEn = c.NameEn, count = db.Bookings.Count(b => b.Property!.CityId == c.Id) }).ToListAsync(),
                latest = (await db.Bookings.WithDetails().OrderByDescending(b => b.CreatedAt).Take(8).ToListAsync()).Select(GuestEndpoints.BookingView),
            };
        });

        // ---- Users of every app ----
        g.MapGet("/users", async (UserRole? role, string? q, VerificationStatus? verification, bool? deleted, HttpContext http, int? page, int? pageSize, AppDb db) =>
        {
            var u = db.Users.Where(x => (x.DeletedAt != null) == (deleted == true));
            if (verification is { } v) u = u.Where(x => x.VerificationStatus == v);
            if (role is { } r) u = u.Where(x => x.Role == r);
            if (!string.IsNullOrWhiteSpace(q)) u = u.Where(x => EF.Functions.ILike(x.FullName, $"%{q}%") || x.Phone.Contains(q) || (x.Email != null && x.Email.Contains(q)));
            var rows = u.OrderByDescending(x => x.CreatedAt).Select(x => new
            {
                x.Id, x.FullName, x.Phone, x.Email, x.Role, x.AvatarUrl, x.IsActive, x.CreatedAt, x.VerificationStatus, x.DisabledReason,
                bookings = db.Bookings.Count(b => b.GuestId == x.Id),
                properties = db.Properties.Count(p => p.HostId == x.Id),
                services = db.Services.Count(s => s.ProviderId == x.Id),
            });
            return page == null ? await rows.Take(500).ToListAsync() : await (await rows.Page(http, page, pageSize)).ToListAsync();
        });

        g.MapPost("/users", async (CreateUserReq r, AppDb db, AuditService audit) =>
        {
            var phone = new string(r.Phone.Where(char.IsDigit).ToArray());
            if (await db.Users.AnyAsync(u => u.Phone == phone)) return Results.Conflict(new { error = "already_registered" });
            var u = new User { FullName = r.FullName, Phone = phone, Email = r.Email, Role = r.Role };
            db.Users.Add(u);
            audit.Log("user.create", "user", u.Id, $"إنشاء حساب {r.Role}: {r.FullName}");
            await db.SaveChangesAsync();
            return Results.Ok(u.ToDto());
        });

        // Enable/disable (with a reason), details and deletion: see VerificationEndpoints.

        g.MapPost("/users/{id:guid}/role/{role}", async (Guid id, UserRole role, System.Security.Claims.ClaimsPrincipal p, AppDb db, AuditService audit) =>
        {
            var u = await db.Users.FindAsync(id);
            if (u == null || u.DeletedAt != null) return Results.NotFound();
            if (id == p.UserId()) return Results.BadRequest(new { error = "cannot_change_self" });
            audit.Log("user.role", "user", id, $"تغيير الدور: {u.Role} → {role}");
            u.Role = role;
            await db.SaveChangesAsync();
            return Results.Ok();
        });

        // ---- Property moderation ----
        g.MapGet("/properties", async (PropertyStatus? status, string? q, HttpContext http, int? page, int? pageSize, AppDb db) =>
        {
            var p = db.Properties.AsQueryable();
            if (status is { } s) p = p.Where(x => x.Status == s);
            if (!string.IsNullOrWhiteSpace(q)) p = p.Where(x => EF.Functions.ILike(x.Title, $"%{q}%") || x.Code.Contains(q.ToUpper()));
            var rows = p.OrderByDescending(x => x.CreatedAt).Select(x => new
            {
                card = new { x.Id, x.Code, x.Title, image = x.Images.OrderBy(i => i.Order).Select(i => i.Url).FirstOrDefault(), x.Status, x.IsFeatured, x.LocationGuaranteed, x.PricePerNight, x.Rating, x.CreatedAt, x.SubmittedAt, x.ReviewReason, images = x.Images.Count, docs = x.Documents.Count },
                host = new { x.Host!.Id, x.Host.FullName, x.Host.Phone },
                city = x.City!.NameAr, type = x.Type!.NameAr,
            });
            return page == null ? await rows.Take(500).ToListAsync() : await (await rows.Page(http, page, pageSize)).ToListAsync();
        });

        // Review decisions (approve / reject with reason / hide): see AdminOpsEndpoints.

        g.MapPost("/properties/{id:guid}/{flag:regex(^(featured|guarantee)$)}", async (Guid id, string flag, AppDb db, AuditService audit) =>
        {
            var p = await db.Properties.FindAsync(id);
            if (p == null) return Results.NotFound();
            if (flag == "featured") p.IsFeatured = !p.IsFeatured;
            else if (flag == "guarantee") p.LocationGuaranteed = !p.LocationGuaranteed;
            else return Results.BadRequest();
            audit.Log($"property.{flag}", "property", id, flag == "featured" ? $"مميز: {p.IsFeatured}" : $"ضمان الموقع: {p.LocationGuaranteed}");
            await db.SaveChangesAsync();
            return Results.Ok(new { p.IsFeatured, p.LocationGuaranteed });
        });

        g.MapDelete("/properties/{id:guid}", async (Guid id, AppDb db, AuditService audit) =>
        {
            var p = await db.Properties.FindAsync(id);
            if (p == null) return Results.NotFound();
            // Bookings and the ledger reference the unit: a unit with history is hidden instead of deleted.
            if (await db.Bookings.AnyAsync(b => b.PropertyId == id)) return Results.Conflict(new { error = "has_bookings" });
            audit.Log("property.delete", "property", id, $"حذف {p.Code} {p.Title}");
            db.Properties.Remove(p);
            await db.SaveChangesAsync();
            return Results.Ok();
        });

        // Bookings: see AdminOpsEndpoints.

        // ---- Services marketplace ----
        g.MapGet("/services", async (HttpContext http, int? page, int? pageSize, AppDb db) =>
            await (await db.Services.OrderBy(s => s.Title).Select(s => new
            {
                s.Id, s.Title, s.Price, s.IsActive, s.Rating, s.ReviewsCount, s.ImageUrl, category = s.Category!.NameAr, provider = s.Provider!.FullName,
                bookings = db.ServiceBookings.Count(b => b.ServiceId == s.Id),
            }).Page(http, page, pageSize)).ToListAsync());

        g.MapPost("/services/{id:guid}/toggle", async (Guid id, AppDb db, AuditService audit) =>
        {
            var s = await db.Services.FindAsync(id);
            if (s == null) return Results.NotFound();
            s.IsActive = !s.IsActive;
            audit.Log("service.toggle", "service", id, $"{s.Title}: {(s.IsActive ? "تفعيل" : "إيقاف")}");
            await db.SaveChangesAsync();
            return Results.Ok(new { s.IsActive });
        });

        g.MapGet("/service-bookings", async (HttpContext http, int? page, int? pageSize, AppDb db) =>
            await (await db.ServiceBookings.OrderByDescending(s => s.CreatedAt).Take(page == null ? 300 : int.MaxValue).Select(s => new
            {
                s.Id, s.ScheduledAt, s.Price, s.Status, s.ProviderNote, s.Rating, service = s.Service!.Title,
                provider = s.Service.Provider!.FullName, host = s.Host!.FullName, property = s.Property!.Title,
            }).Page(http, page, pageSize)).ToListAsync());

        // ---- Catalog: cities, districts, types and every lookup list ----
        g.MapPost("/cities", async (NameReq r, AppDb db) => { var c = new City { NameAr = r.NameAr, NameEn = r.NameEn, ImageUrl = r.ImageUrl }; db.Cities.Add(c); await db.SaveChangesAsync(); return c; });
        g.MapPut("/cities/{id:int}", async (int id, NameReq r, AppDb db) => { var c = (await db.Cities.FindAsync(id))!; c.NameAr = r.NameAr; c.NameEn = r.NameEn; c.ImageUrl = r.ImageUrl; await db.SaveChangesAsync(); return c; });
        g.MapPost("/districts", async (NameReq r, AppDb db) => { var d = new District { CityId = r.CityId!.Value, NameAr = r.NameAr, NameEn = r.NameEn }; db.Districts.Add(d); await db.SaveChangesAsync(); return d; });
        g.MapPost("/types", async (NameReq r, AppDb db) => { var t = new PropertyType { NameAr = r.NameAr, NameEn = r.NameEn, Icon = r.Icon ?? "home" }; db.PropertyTypes.Add(t); await db.SaveChangesAsync(); return t; });
        g.MapPut("/types/{id:int}", async (int id, NameReq r, AppDb db) => { var t = (await db.PropertyTypes.FindAsync(id))!; t.NameAr = r.NameAr; t.NameEn = r.NameEn; t.Icon = r.Icon ?? t.Icon; await db.SaveChangesAsync(); return t; });
        g.MapPost("/lookups", async (NameReq r, AppDb db) => { var l = new Lookup { Kind = r.Kind!.Value, NameAr = r.NameAr, NameEn = r.NameEn, Icon = r.Icon, Min = r.Min, Max = r.Max }; db.Lookups.Add(l); await db.SaveChangesAsync(); return l; });
        g.MapPut("/lookups/{id:int}", async (int id, NameReq r, AppDb db) => { var l = (await db.Lookups.FindAsync(id))!; l.NameAr = r.NameAr; l.NameEn = r.NameEn; l.Icon = r.Icon; l.Min = r.Min; l.Max = r.Max; await db.SaveChangesAsync(); return l; });

        g.MapDelete("/{kind}/{id:int}", async (string kind, int id, AppDb db) =>
        {
            try
            {
                var n = kind switch
                {
                    "cities" => await db.Cities.Where(x => x.Id == id).ExecuteDeleteAsync(),
                    "districts" => await db.Districts.Where(x => x.Id == id).ExecuteDeleteAsync(),
                    "types" => await db.PropertyTypes.Where(x => x.Id == id).ExecuteDeleteAsync(),
                    "lookups" => await db.Lookups.Where(x => x.Id == id).ExecuteDeleteAsync(),
                    "offers" => await db.Offers.Where(x => x.Id == id).ExecuteDeleteAsync(),
                    _ => -1,
                };
                return n < 0 ? Results.NotFound() : Results.Ok();
            }
            catch (DbUpdateException) { return Results.Conflict(new { error = "in_use" }); }
            catch (Npgsql.PostgresException) { return Results.Conflict(new { error = "in_use" }); }
        });

        // ---- Hero slides & featured offers ----
        g.MapGet("/offers", async (AppDb db) => await db.Offers.OrderBy(o => o.Kind).ThenBy(o => o.Order).ToListAsync());
        g.MapPost("/offers", async (OfferReq r, AppDb db) => { var o = new Offer(); FillOffer(o, r); db.Offers.Add(o); await db.SaveChangesAsync(); return o; });
        g.MapPut("/offers/{id:int}", async (int id, OfferReq r, AppDb db) => { var o = (await db.Offers.FindAsync(id))!; FillOffer(o, r); await db.SaveChangesAsync(); return o; });

        // ---- Notifications ----
        g.MapPost("/notifications", async (BroadcastReq r, AppDb db, Notifier notify, AuditService audit) =>
        {
            audit.Log("notification.broadcast", "notification", r.Role?.ToString() ?? "all", r.Title);
            var ids = await db.Users.Where(u => u.IsActive && (r.Role == null || u.Role == r.Role)).Select(u => u.Id).ToListAsync();
            foreach (var id in ids) await notify.Send(id, r.Title, r.Body, "promo");
            return Results.Ok(new { sent = ids.Count });
        });

        // Support tickets: see SupportEndpoints.

        // ---- Platform settings (fees, ranges, site texts) ----
        g.MapGet("/settings", async (AppDb db) => await db.Settings.OrderBy(s => s.Key).ToListAsync());
        g.MapPut("/settings", async (Dictionary<string, string> values, AppDb db, AuditService audit) =>
        {
            var changed = new Dictionary<string, string>();
            foreach (var (k, v) in values)
            {
                var s = await db.Settings.FindAsync(k);
                if (s == null) { db.Settings.Add(new Setting { Key = k, Value = v }); changed[k] = $"→ {v}"; }
                else if (s.Value != v) { changed[k] = $"{s.Value} → {v}"; s.Value = v; }
            }
            if (changed.Count > 0) audit.Log("settings.update", "settings", "platform", string.Join(" · ", changed.Select(c => $"{c.Key}: {c.Value}")), changed);
            await db.SaveChangesAsync();
            return Results.Ok();
        });
    }

    static void FillOffer(Offer o, OfferReq r)
    {
        o.Kind = r.Kind; o.Title = r.Title; o.Subtitle = r.Subtitle; o.ImageUrl = r.ImageUrl; o.Badge = r.Badge;
        o.Link = r.Link; o.IsActive = r.IsActive; o.Order = r.Order;
    }
}
