using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using MyProject.API.Data;
using MyProject.API.Services;

namespace MyProject.API.Endpoints;

public record SendOtpReq(string Phone, string Mode);
public record VerifyReq(string Phone, string Code, string? FullName, string? Email, UserRole? Role, bool AcceptTerms, string? ReferralCode = null);
public record UpdateMeReq(string FullName, string? Email, string? Phone, string? Address, DateOnly? BirthDate, string? AvatarUrl, string? Bio);

public static class AuthEndpoints
{
    public static string Normalize(string phone) => new(phone.Where(char.IsDigit).ToArray());

    public static void MapAuth(this WebApplication app)
    {
        var g = app.MapGroup("/api/auth").RequireRateLimiting("auth");

        g.MapPost("/send-otp", async (SendOtpReq req, HttpContext http, AppDb db, IWebHostEnvironment env, IConfiguration config, OtpSender sender, ILogger<Program> log) =>
        {
            var phone = Normalize(req.Phone);
            if (phone.Length < 9) return Results.BadRequest(new { error = "invalid_phone" });
            var exists = await db.Users.AnyAsync(u => u.Phone == phone);
            if (req.Mode == "login" && !exists) return Results.NotFound(new { error = "not_registered" });
            if (req.Mode == "register" && exists) return Results.Conflict(new { error = "already_registered" });

            // Limits: one code per phone per minute, 5 per phone per hour, 30 per network per hour.
            var now = DateTime.UtcNow;
            var ip = http.Connection.RemoteIpAddress?.ToString();
            var last = await db.OtpSends.Where(o => o.Phone == phone).OrderByDescending(o => o.At).Select(o => (DateTime?)o.At).FirstOrDefaultAsync();
            if (last > now.AddSeconds(-60)) return Results.Json(new { error = "wait", retryAfter = (int)(60 - (now - last.Value).TotalSeconds) }, statusCode: 429);
            if (await db.OtpSends.CountAsync(o => o.Phone == phone && o.At > now.AddHours(-1)) >= 5
                || (ip != null && await db.OtpSends.CountAsync(o => o.Ip == ip && o.At > now.AddHours(-1)) >= 30))
                return Results.Json(new { error = "too_many_codes" }, statusCode: 429);

            var code = System.Security.Cryptography.RandomNumberGenerator.GetInt32(100000, 1000000).ToString();
            db.OtpCodes.RemoveRange(db.OtpCodes.Where(o => o.Phone == phone));
            db.OtpCodes.Add(new OtpCode { Phone = phone, Code = code, ExpiresAt = now.AddMinutes(5) });
            db.OtpSends.Add(new OtpSend { Phone = phone, Ip = ip });
            await db.OtpSends.Where(o => o.At < now.AddDays(-2)).ExecuteDeleteAsync();
            await db.SaveChangesAsync();

            // WhatsApp / SMS when a provider is linked. Otherwise the code is only logged, and shown in the dialog in
            // Development or when ShowOtpOnScreen=true (demo servers only: anyone could sign in as anyone).
            var channel = sender.AnyLinked ? await sender.Send(phone, code) : null;
            if (channel == null) log.LogInformation("OTP for {Phone}: {Code}", phone, code);
            if (sender.AnyLinked && channel == null && !env.IsDevelopment() && !config.GetValue<bool>("ShowOtpOnScreen"))
                return Results.Json(new { error = "otp_send_failed" }, statusCode: 502);
            var showCode = channel == null && (env.IsDevelopment() || config.GetValue<bool>("ShowOtpOnScreen"));
            return Results.Ok(new { sent = true, channel, devCode = showCode ? code : null });
        });

        g.MapPost("/verify", async (VerifyReq req, HttpContext http, AppDb db, TokenService tokens, ReferralService referrals) =>
        {
            var phone = Normalize(req.Phone);
            var otp = await db.OtpCodes.FirstOrDefaultAsync(o => o.Phone == phone);
            if (otp == null || otp.ExpiresAt < DateTime.UtcNow) return Results.BadRequest(new { error = "code_expired" });
            if (otp.Code != req.Code)
            {
                otp.Attempts++;
                if (otp.Attempts >= 5) db.OtpCodes.Remove(otp);
                await db.SaveChangesAsync();
                return Results.BadRequest(new { error = "invalid_code" });
            }
            db.OtpCodes.Remove(otp);

            var user = await db.Users.FirstOrDefaultAsync(u => u.Phone == phone);
            var isNew = user == null;
            if (user == null)
            {
                if (string.IsNullOrWhiteSpace(req.FullName)) return Results.BadRequest(new { error = "name_required" });
                if (!req.AcceptTerms) return Results.BadRequest(new { error = "terms_required" });
                user = new User
                {
                    Phone = phone, FullName = req.FullName.Trim(), Email = req.Email,
                    Role = req.Role is UserRole.Host or UserRole.Provider ? req.Role.Value : UserRole.Guest,
                };
                db.Users.Add(user);
            }
            else if (!user.IsActive) return Results.Json(new { error = "account_disabled" }, statusCode: 403);
            else if (req.Role is UserRole.Host && user.Role == UserRole.Guest) user.Role = UserRole.Host; // guests can become hosts

            await db.SaveChangesAsync();
            if (isNew) await referrals.OnSignup(user, req.ReferralCode);
            var device = http.Request.Headers["X-Device-Id"].FirstOrDefault();
            db.LoginEvents.Add(new LoginEvent
            {
                UserId = user.Id, Ip = http.Connection.RemoteIpAddress?.ToString(),
                DeviceId = device is { Length: > 0 and <= 64 } ? device : null, UserAgent = http.Request.Headers.UserAgent.ToString() is { } ua && ua.Length > 300 ? ua[..300] : http.Request.Headers.UserAgent.ToString(),
            });
            await db.SaveChangesAsync();
            return Results.Ok(new { token = tokens.Create(user), user = user.ToDto() });
        });

        var me = app.MapGroup("/api/me").RequireAuthorization();
        me.MapGet("/", async (ClaimsPrincipal p, AppDb db) =>
            await db.Users.FindAsync(p.UserId()) is { } u ? Results.Ok(u.ToDto()) : Results.Unauthorized());

        me.MapPut("/", async (UpdateMeReq req, ClaimsPrincipal p, AppDb db) =>
        {
            var u = await db.Users.FindAsync(p.UserId());
            if (u == null) return Results.Unauthorized();
            u.FullName = req.FullName; u.Email = req.Email; u.Address = req.Address; u.BirthDate = req.BirthDate;
            u.AvatarUrl = req.AvatarUrl ?? u.AvatarUrl; u.Bio = req.Bio;
            u.ProfileCompleted = !string.IsNullOrWhiteSpace(u.FullName) && !string.IsNullOrWhiteSpace(u.Email);
            await db.SaveChangesAsync();
            return Results.Ok(u.ToDto());
        });

        // Lets a guest open the host dashboard without re-registering.
        me.MapPost("/become-host", async (ClaimsPrincipal p, AppDb db, TokenService tokens) =>
        {
            var u = (await db.Users.FindAsync(p.UserId()))!;
            if (u.Role == UserRole.Guest) u.Role = UserRole.Host;
            await db.SaveChangesAsync();
            return Results.Ok(new { token = tokens.Create(u), user = u.ToDto() });
        });

        me.MapGet("/notifications", async (ClaimsPrincipal p, AppDb db) =>
            await db.Notifications.Where(n => n.UserId == p.UserId()).OrderByDescending(n => n.CreatedAt).Take(50).ToListAsync());

        me.MapPost("/notifications/read", async (ClaimsPrincipal p, AppDb db) =>
        {
            await db.Notifications.Where(n => n.UserId == p.UserId() && !n.IsRead).ExecuteUpdateAsync(s => s.SetProperty(n => n.IsRead, true));
            return Results.Ok();
        });

        app.MapPost("/api/uploads", async (IFormFileCollection files, IFileStorage storage) =>
        {
            var urls = new List<string>();
            foreach (var f in files.Take(20))
            {
                if (f.Length > 50 * 1024 * 1024) continue;
                urls.Add(await storage.Save(f));
            }
            return Results.Ok(urls);
        }).RequireAuthorization().DisableAntiforgery();
    }
}
