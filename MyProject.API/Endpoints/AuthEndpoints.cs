using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using MyProject.API.Data;
using MyProject.API.Services;

namespace MyProject.API.Endpoints;

public record SendOtpReq(string Phone, string Mode);
public record VerifyReq(string Phone, string Code, string? FullName, string? Email, UserRole? Role, bool AcceptTerms, string? ReferralCode = null, string? SocialTicket = null);
public record SocialReq(string Provider, string IdToken, string? FullName);
public record DeleteMeReq(string? Reason);
public record UpdateMeReq(string FullName, string? Email, string? Phone, string? Address, DateOnly? BirthDate, string? AvatarUrl, string? Bio);

public static class AuthEndpoints
{
    public static string Normalize(string phone) => new(phone.Where(char.IsDigit).ToArray());

    static void LogLogin(AppDb db, HttpContext http, Guid userId)
    {
        var device = http.Request.Headers["X-Device-Id"].FirstOrDefault();
        var ua = http.Request.Headers.UserAgent.ToString();
        db.LoginEvents.Add(new LoginEvent
        {
            UserId = userId, Ip = http.Connection.RemoteIpAddress?.ToString(),
            DeviceId = device is { Length: > 0 and <= 64 } ? device : null, UserAgent = ua.Length > 300 ? ua[..300] : ua,
        });
    }

    public static void MapAuth(this WebApplication app)
    {
        var g = app.MapGroup("/api/auth").RequireRateLimiting("auth");

        g.MapPost("/send-otp", async (SendOtpReq req, HttpContext http, AppDb db, IWebHostEnvironment env, IConfiguration config, OtpSender sender, ILogger<Program> log) =>
        {
            var phone = Normalize(req.Phone);
            if (phone.Length < 9) return Results.BadRequest(new { error = "invalid_phone" });
            var exists = await db.Users.AnyAsync(u => u.Phone == phone);
            // "any" is used after Google/Apple sign-in: the number may be new or already registered.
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

        // Google / Apple sign-in. A linked account gets a token straight away; a new one gets a ticket and confirms a phone
        // number once (send-otp with mode "any", then verify with socialTicket), so every account still has a verified phone.
        g.MapPost("/social", async (SocialReq req, HttpContext http, AppDb db, TokenService tokens, SocialAuth social, ILogger<Program> log) =>
        {
            var provider = (req.Provider ?? "").ToLowerInvariant();
            if (provider is not ("google" or "apple")) return Results.BadRequest(new { error = "invalid_provider" });
            if (social.ClientIds(provider).Length == 0) return Results.Json(new { error = "social_not_configured" }, statusCode: 503);
            SocialIdentity? id;
            try { id = await social.Validate(provider, req.IdToken); }
            catch (Exception e) { log.LogWarning(e, "Could not check {Provider} token", provider); return Results.Json(new { error = "social_unavailable" }, statusCode: 502); }
            if (id == null) return Results.BadRequest(new { error = "invalid_social_token" });
            // Apple sends the name only to the app, and only the first time.
            if (string.IsNullOrWhiteSpace(id.Name) && !string.IsNullOrWhiteSpace(req.FullName)) id = id with { Name = req.FullName.Trim() };

            var user = provider == "google"
                ? await db.Users.FirstOrDefaultAsync(u => u.GoogleId == id.Subject)
                : await db.Users.FirstOrDefaultAsync(u => u.AppleId == id.Subject);
            if (user == null) return Results.Ok(new { needsPhone = true, ticket = social.CreateTicket(id), name = id.Name, email = id.Email });
            if (!user.IsActive || user.DeletedAt != null) return Results.Json(new { error = "account_disabled" }, statusCode: 403);
            LogLogin(db, http, user.Id);
            await db.SaveChangesAsync();
            return Results.Ok(new { token = tokens.Create(user), user = user.ToDto() });
        });

        g.MapPost("/verify", async (VerifyReq req, HttpContext http, AppDb db, TokenService tokens, ReferralService referrals, SocialAuth social) =>
        {
            var phone = Normalize(req.Phone);
            SocialIdentity? linking = null;
            if (!string.IsNullOrEmpty(req.SocialTicket) && (linking = social.ReadTicket(req.SocialTicket)) == null)
                return Results.BadRequest(new { error = "social_ticket_expired" });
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
                var fullName = string.IsNullOrWhiteSpace(req.FullName) ? linking?.Name : req.FullName;
                if (string.IsNullOrWhiteSpace(fullName)) return Results.BadRequest(new { error = "name_required" });
                if (!req.AcceptTerms) return Results.BadRequest(new { error = "terms_required" });
                user = new User
                {
                    Phone = phone, FullName = fullName.Trim(), Email = string.IsNullOrWhiteSpace(req.Email) ? linking?.Email : req.Email,
                    Role = req.Role is UserRole.Host or UserRole.Provider ? req.Role.Value : UserRole.Guest,
                };
                db.Users.Add(user);
            }
            else if (!user.IsActive) return Results.Json(new { error = "account_disabled" }, statusCode: 403);
            else if (req.Role is UserRole.Host && user.Role == UserRole.Guest) user.Role = UserRole.Host; // guests can become hosts

            if (linking != null)
            {
                var current = linking.Provider == "google" ? user.GoogleId : user.AppleId;
                if (current != null && current != linking.Subject) return Results.Conflict(new { error = "phone_linked_to_other_account" });
                var takenBy = linking.Provider == "google"
                    ? await db.Users.AnyAsync(u => u.GoogleId == linking.Subject && u.Id != user.Id)
                    : await db.Users.AnyAsync(u => u.AppleId == linking.Subject && u.Id != user.Id);
                if (takenBy) return Results.Conflict(new { error = "social_already_linked" });
                if (linking.Provider == "google") user.GoogleId = linking.Subject; else user.AppleId = linking.Subject;
                if (string.IsNullOrWhiteSpace(user.Email) && linking.Email != null) user.Email = linking.Email;
            }

            await db.SaveChangesAsync();
            if (isNew) await referrals.OnSignup(user, req.ReferralCode);
            LogLogin(db, http, user.Id);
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

        // Without ?page: the latest 50 (website bell). With ?page: that page of the full history.
        // The user deletes their own account from the app (required by the App Store). Same rules as an admin delete:
        // not while a stay is active, a claim is open or money is owed either way.
        me.MapPost("/delete", async (DeleteMeReq? req, ClaimsPrincipal p, AppDb db, PrivateFiles files, LedgerService ledger, AuditService audit) =>
        {
            var u = await db.Users.FindAsync(p.UserId());
            if (u == null || u.DeletedAt != null) return Results.Unauthorized();
            if (u.Role == UserRole.Admin) return Results.BadRequest(new { error = "cannot_delete_admin" });
            var reason = string.IsNullOrWhiteSpace(req?.Reason) ? "حذف بطلب المستخدم" : $"حذف بطلب المستخدم: {req.Reason.Trim()[..Math.Min(req.Reason.Trim().Length, 300)]}";
            return await AccountDeletion.Delete(u, reason, db, files, ledger, audit) is { } error ? Results.Conflict(new { error }) : Results.Ok();
        });

        me.MapGet("/notifications", async (int? page, int? pageSize, HttpContext http, ClaimsPrincipal p, AppDb db) =>
        {
            var q = db.Notifications.Where(n => n.UserId == p.UserId()).OrderByDescending(n => n.CreatedAt);
            return page == null ? await q.Take(50).ToListAsync() : await (await q.Page(http, page, pageSize)).ToListAsync();
        });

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
