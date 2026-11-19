using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Text;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using MyProject.API.Data;
using MyProject.API.Hubs;

namespace MyProject.API.Services;

public class TokenService(IConfiguration config)
{
    public string Create(User user)
    {
        var key = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(config["Jwt:Key"]!));
        var token = new JwtSecurityToken(
            issuer: config["Jwt:Issuer"],
            audience: config["Jwt:Issuer"],
            claims:
            [
                new Claim(ClaimTypes.NameIdentifier, user.Id.ToString()),
                new Claim(ClaimTypes.Name, user.FullName),
                new Claim(ClaimTypes.Role, user.Role.ToString()),
            ],
            expires: DateTime.UtcNow.AddDays(30),
            signingCredentials: new SigningCredentials(key, SecurityAlgorithms.HmacSha256));
        return new JwtSecurityTokenHandler().WriteToken(token);
    }
}

/// <summary>Stores a notification and pushes it live over SignalR to the user's group.</summary>
public class Notifier(AppDb db, IHubContext<NotificationHub> hub)
{
    public async Task Send(Guid userId, string title, string body, string type = "info", string? link = null)
    {
        var n = new Notification { UserId = userId, Title = title, Body = body, Type = type, Link = link };
        db.Notifications.Add(n);
        await db.SaveChangesAsync();
        await hub.Clients.Group(userId.ToString()).SendAsync("notification", n);
    }
}

/// <summary>File storage abstraction: local disk now, swap for Cloudinary/S3 by registering another implementation.</summary>
public interface IFileStorage
{
    Task<string> Save(IFormFile file);
}

public class LocalFileStorage(IWebHostEnvironment env) : IFileStorage
{
    public async Task<string> Save(IFormFile file)
    {
        var dir = Path.Combine(env.ContentRootPath, "wwwroot", "uploads");
        Directory.CreateDirectory(dir);
        var name = $"{Guid.NewGuid():N}{Path.GetExtension(file.FileName).ToLowerInvariant()}";
        await using var fs = File.Create(Path.Combine(dir, name));
        await file.CopyToAsync(fs);
        return $"/uploads/{name}";
    }
}

public record Quote(int Nights, decimal NightPrice, decimal Subtotal, decimal ServiceFee, decimal Vat, decimal Deposit, decimal Total);

public class PricingService(AppDb db)
{
    public async Task<decimal> Setting(string key, decimal fallback)
    {
        var s = await db.Settings.FindAsync(key);
        return s != null && decimal.TryParse(s.Value, out var v) ? v : fallback;
    }

    /// <summary>One night's price and where it came from (base listing price, a season, a calendar price) plus any automatic discount.</summary>
    public record Night(DateOnly Date, decimal Price, decimal BeforeDiscount, string Source, string? Season, decimal DiscountPercent, string? Discount);

    public static DateTime SaudiNow(DateTime utc) => utc.AddHours(3);

    /// <summary>
    /// Price of every night in [from, to). Precedence: the night's own calendar price, then the newest season covering it,
    /// then the host's standing price for that weekday, then the listing price after its discount. The automatic discounts live at <paramref name="nowUtc"/> (Saudi clock) are added together and applied on top.
    /// </summary>
    public async Task<List<Night>> NightsAsync(Property p, DateOnly from, DateOnly to, DateTime? nowUtc = null)
    {
        var custom = await db.PropertyDays.Where(d => d.PropertyId == p.Id && d.Date >= from && d.Date < to && d.Price != null).ToDictionaryAsync(d => d.Date, d => d.Price!.Value);
        var seasons = await db.PropertySeasons.Where(s => s.PropertyId == p.Id && s.From < to && s.To >= from).OrderByDescending(s => s.CreatedAt).ToListAsync();
        var rules = await db.DiscountRules.Where(r => r.PropertyId == p.Id && r.IsActive).ToListAsync();
        var weekly = await db.WeekdayPrices.Where(w => w.PropertyId == p.Id).ToDictionaryAsync(w => w.Weekday, w => w.Price);
        var now = SaudiNow(nowUtc ?? DateTime.UtcNow);
        var list = new List<Night>();
        for (var d = from; d < to; d = d.AddDays(1))
        {
            decimal price; string source; string? season = null;
            if (custom.TryGetValue(d, out var c)) { price = c; source = "custom"; }
            else if (seasons.FirstOrDefault(s => s.From <= d && s.To >= d && (s.Weekdays.Count == 0 || s.Weekdays.Contains((int)d.DayOfWeek))) is { } s) { price = s.Price; source = "season"; season = s.Name; }
            else if (weekly.TryGetValue((int)d.DayOfWeek, out var wp)) { price = wp; source = "weekday"; }
            else { price = p.EffectivePrice; source = "base"; }
            var (pct, names) = AutoDiscount(rules, d, now);
            list.Add(new Night(d, Math.Round(price * (100 - pct) / 100m, 2), price, source, season, pct, names));
        }
        return list;
    }

    /// <summary>Highest combined automatic discount a night can get, so stacked rules never make it free.</summary>
    public const decimal MaxAutoDiscountPercent = 90;

    /// <summary>
    /// Automatic discounts stack through the Saudi day: each rule that has started today (and has not reached its EndTime) adds its
    /// percent to the total for nights today .. today + DaysAhead. Nothing is stored, so the total is back to zero at midnight.
    /// </summary>
    public static (decimal Percent, string? Names) AutoDiscount(IEnumerable<PropertyDiscountRule> rules, DateOnly night, DateTime saudiNow)
    {
        var today = DateOnly.FromDateTime(saudiNow);
        var clock = TimeOnly.FromDateTime(saudiNow);
        var live = rules.Where(r => r.IsActive && night >= today && night.DayNumber - today.DayNumber <= r.DaysAhead
                && (r.Weekdays.Count == 0 || r.Weekdays.Contains((int)today.DayOfWeek))
                && TimeOnly.TryParse(r.StartTime, out var st) && clock >= st
                && (r.EndTime == null || !TimeOnly.TryParse(r.EndTime, out var et) || clock < et))
            .OrderBy(r => r.StartTime).ToList();
        return live.Count == 0 ? (0, null) : (Math.Min(live.Sum(r => r.Percent), MaxAutoDiscountPercent), string.Join(" + ", live.Select(r => r.Name)));
    }

    public async Task<Quote> QuoteAsync(Property p, DateOnly from, DateOnly to)
    {
        var nights = Math.Max(1, to.DayNumber - from.DayNumber);
        var feePct = await Setting("serviceFeePercent", 5);
        var vatPct = await Setting("vatPercent", 15);
        var subtotal = (await NightsAsync(p, from, from.AddDays(nights))).Sum(n => n.Price);
        var nightPrice = Math.Round(subtotal / nights, 2);
        var fee = Math.Round(subtotal * feePct / 100, 2);
        var vat = Math.Round((subtotal + fee) * vatPct / 100, 2);
        var deposit = p.Deposit ?? 0;
        return new Quote(nights, nightPrice, subtotal, fee, vat, deposit, subtotal + fee + vat + deposit);
    }

    public async Task<bool> IsAvailable(Guid propertyId, DateOnly from, DateOnly to, Guid? ignoreBooking = null) =>
        !await db.PropertyDays.AnyAsync(d => d.PropertyId == propertyId && d.Blocked && d.Date >= from && d.Date < to)
        && await db.Bookings.AllAsync(b => b.PropertyId != propertyId || b.Id == ignoreBooking
            || b.Status == BookingStatus.Cancelled || b.CheckOut <= from || b.CheckIn >= to);
}

public static class ClaimsExtensions
{
    public static Guid UserId(this ClaimsPrincipal user) => Guid.Parse(user.FindFirstValue(ClaimTypes.NameIdentifier)!);
}
