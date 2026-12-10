using System.Text;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using MyProject.API.Data;
using MyProject.API.Endpoints;
using MyProject.API.Hubs;
using MyProject.API.Services;

var builder = WebApplication.CreateBuilder(args);

// DATABASE_URL: a postgresql://user:pass@host/db link as Neon, Render, Railway and others give it.
if (Environment.GetEnvironmentVariable("DATABASE_URL") is { Length: > 0 } dbUrl)
{
    var uri = new Uri(dbUrl);
    var userInfo = uri.UserInfo.Split(':', 2);
    builder.Configuration["ConnectionStrings:Default"] =
        $"Host={uri.Host};Port={(uri.Port > 0 ? uri.Port : 5432)};Database={uri.AbsolutePath.TrimStart('/')};" +
        $"Username={Uri.UnescapeDataString(userInfo[0])};Password={Uri.UnescapeDataString(userInfo.ElementAtOrDefault(1) ?? "")};" +
        $"SSL Mode={Environment.GetEnvironmentVariable("DB_SSL_MODE") ?? "Require"}";
}
// Render Blueprints hand the database over as separate DB_HOST / DB_NAME / DB_USER / DB_PASSWORD values.
else if (Environment.GetEnvironmentVariable("DB_HOST") is { Length: > 0 } dbHost)
{
    builder.Configuration["ConnectionStrings:Default"] =
        $"Host={dbHost};Port={Environment.GetEnvironmentVariable("DB_PORT") ?? "5432"};" +
        $"Database={Environment.GetEnvironmentVariable("DB_NAME")};Username={Environment.GetEnvironmentVariable("DB_USER")};" +
        $"Password={Environment.GetEnvironmentVariable("DB_PASSWORD")};" +
        $"SSL Mode={Environment.GetEnvironmentVariable("DB_SSL_MODE") ?? "Require"}";
}

// Error monitoring: only when Sentry__Dsn is set on the server.
if (builder.Configuration["Sentry:Dsn"] is { Length: > 0 } sentryDsn)
    builder.WebHost.UseSentry(o => { o.Dsn = sentryDsn; o.TracesSampleRate = 0.1; o.SendDefaultPii = false; });

builder.Services.AddOpenApi();
builder.Services.AddDbContext<AppDb>(o => o.UseNpgsql(builder.Configuration.GetConnectionString("Default"), x => x.UseNetTopologySuite()));
// A failing background job (push, SMS, payment sweep…) is logged by the job itself; it must never stop the whole API.
builder.Services.Configure<HostOptions>(o => o.BackgroundServiceExceptionBehavior = BackgroundServiceExceptionBehavior.Ignore);
builder.Services.ConfigureHttpJsonOptions(o => o.SerializerOptions.Converters.Add(new JsonStringEnumConverter()));
builder.Services.AddSignalR().AddJsonProtocol(o => o.PayloadSerializerOptions.Converters.Add(new JsonStringEnumConverter()));

// appsettings.json holds a public dev key. On a server without its own Jwt__Key, use a random one instead
// (people just sign in again after a restart) so nobody can forge tokens with the published key.
if (!builder.Environment.IsDevelopment() && builder.Configuration["Jwt:Key"]?.StartsWith("dev-only-") != false)
{
    builder.Configuration["Jwt:Key"] = Convert.ToBase64String(System.Security.Cryptography.RandomNumberGenerator.GetBytes(48));
    Console.WriteLine("warn: Jwt__Key is not set; using a random signing key until the next restart.");
}

builder.Services.AddScoped<TokenService>();
builder.Services.AddSingleton<SocialAuth>();
builder.Services.AddScoped<Notifier>();
builder.Services.AddScoped<PricingService>();
builder.Services.AddScoped<ChatGuard>();
builder.Services.Configure<PaymentOptions>(builder.Configuration.GetSection("Payments"));
builder.Services.AddHttpClient();
builder.Services.AddScoped<IPaymentGateway, MoyasarGateway>();
builder.Services.AddScoped<IPaymentGateway, TamaraGateway>();
builder.Services.AddScoped<IPaymentGateway, TabbyGateway>();
builder.Services.AddScoped<IPaymentGateway, DemoGateway>();
builder.Services.AddScoped<CouponService>();
builder.Services.AddScoped<PaymentService>();
builder.Services.AddHostedService<PaymentSweeper>();
if (CloudinaryFileStorage.Configured(builder.Configuration)) builder.Services.AddSingleton<IFileStorage, CloudinaryFileStorage>();
else builder.Services.AddSingleton<IFileStorage, LocalFileStorage>();
builder.Services.Configure<MessagingOptions>(builder.Configuration.GetSection("Messaging"));
builder.Services.AddScoped<SmsSender>();
builder.Services.AddScoped<WhatsAppSender>();
builder.Services.AddScoped<EmailSender>();
builder.Services.AddScoped<OtpSender>();
builder.Services.AddSingleton<OutboundQueue>();
builder.Services.AddHostedService<OutboundWorker>();
builder.Services.AddSingleton<WebPushService>();
builder.Services.AddHostedService<WebPushWorker>();
builder.Services.AddSingleton<MobilePushService>();
builder.Services.AddHostedService<MobilePushWorker>();
builder.Services.AddScoped<ReferralService>();
builder.Services.AddScoped<CalendarSync>();
builder.Services.AddHostedService<PlatformJobs>();
builder.Services.AddRateLimiter(o =>
{
    o.RejectionStatusCode = 429;
    // Sign-in endpoints: per IP, so nobody can burn the SMS balance or brute-force codes.
    o.AddPolicy("auth", http => System.Threading.RateLimiting.RateLimitPartition.GetFixedWindowLimiter(
        http.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new System.Threading.RateLimiting.FixedWindowRateLimiterOptions { PermitLimit = 20, Window = TimeSpan.FromMinutes(1) }));
});
builder.Services.AddHttpContextAccessor();
builder.Services.AddScoped<AuditService>();
builder.Services.AddScoped<PrivateFiles>();
builder.Services.AddScoped<CancellationService>();
builder.Services.AddScoped<LedgerService>();
// Claim evidence can include videos.
builder.Services.Configure<Microsoft.AspNetCore.Http.Features.FormOptions>(o => o.MultipartBodyLengthLimit = 220 * 1024 * 1024);
builder.WebHost.ConfigureKestrel(o => o.Limits.MaxRequestBodySize = 220 * 1024 * 1024);

builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme).AddJwtBearer(o =>
{
    o.TokenValidationParameters = new TokenValidationParameters
    {
        ValidIssuer = builder.Configuration["Jwt:Issuer"],
        ValidAudience = builder.Configuration["Jwt:Issuer"],
        IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(builder.Configuration["Jwt:Key"]!)),
    };
    // SignalR sends the token in the query string for WebSockets.
    o.Events = new JwtBearerEvents
    {
        OnMessageReceived = ctx =>
        {
            if (ctx.Request.Path.StartsWithSegments("/hubs")) ctx.Token = ctx.Request.Query["access_token"];
            return Task.CompletedTask;
        },
        // A token stays valid for 30 days, so check the account on every request: disabled or deleted accounts are
        // locked out at once, and a role change applies immediately (the role claim is replaced with the stored one).
        OnTokenValidated = async ctx =>
        {
            var db = ctx.HttpContext.RequestServices.GetRequiredService<AppDb>();
            var id = ctx.Principal?.FindFirst(System.Security.Claims.ClaimTypes.NameIdentifier)?.Value;
            var user = Guid.TryParse(id, out var uid)
                ? await db.Users.AsNoTracking().Where(u => u.Id == uid).Select(u => new { u.IsActive, u.DeletedAt, u.Role, u.StaffPermissions }).FirstOrDefaultAsync()
                : null;
            if (user == null || !user.IsActive || user.DeletedAt != null) { ctx.Fail("account_disabled"); return; }
            var identity = (System.Security.Claims.ClaimsIdentity)ctx.Principal!.Identity!;
            foreach (var c in identity.FindAll(System.Security.Claims.ClaimTypes.Role).ToList()) identity.RemoveClaim(c);
            identity.AddClaim(new System.Security.Claims.Claim(System.Security.Claims.ClaimTypes.Role, user.Role.ToString()));
            if (user.Role == MyProject.API.Data.UserRole.Admin && user.StaffPermissions != null) identity.AddClaim(new System.Security.Claims.Claim("perms", user.StaffPermissions));
            // Tokens from the removed co-host feature no longer grant anything; the person signs in again as themselves.
            if (identity.FindFirst("acting_host") != null) { ctx.Fail("session_expired"); return; }
        },
    };
});
builder.Services.AddAuthorization();
builder.Services.AddCors(o => o.AddDefaultPolicy(p => p
    .WithOrigins(builder.Configuration.GetSection("Cors:Origins").Get<string[]>() ?? ["http://localhost:5173"])
    .AllowAnyHeader().AllowAnyMethod().AllowCredentials()));

var app = builder.Build();

using (var scope = app.Services.CreateScope())
{
    var db = scope.ServiceProvider.GetRequiredService<AppDb>();
    // Databases created earlier with EnsureCreated have every InitialCreate table but no migrations history:
    // mark InitialCreate as applied for them, then apply the newer migrations as usual.
    await db.Database.ExecuteSqlRawAsync("""
        CREATE TABLE IF NOT EXISTS "__EFMigrationsHistory" ("MigrationId" varchar(150) PRIMARY KEY, "ProductVersion" varchar(32) NOT NULL);
        INSERT INTO "__EFMigrationsHistory" SELECT '20261117210111_InitialCreate', '10.0.3'
        WHERE EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'Users')
        ON CONFLICT DO NOTHING;
        """);
    await db.Database.MigrateAsync();
    // Demo data (listings + demo accounts incl. admin 0500000000) — always in Development, on a server only when SeedDemoData=true.
    // It does nothing if the database already has data.
    if (app.Environment.IsDevelopment() || app.Configuration.GetValue<bool>("SeedDemoData")) { await Seed.Run(db); await Seed.DemoMessages(db); }
    await BookingOps.EnsureSettings(db);
    await BookingOps.EnsureDefaultPolicy(db);
    await GrowthEndpoints.EnsureContent(db);
    await scope.ServiceProvider.GetRequiredService<LedgerService>().Backfill();
}

if (app.Environment.IsDevelopment()) app.MapOpenApi();

app.UseCors();
app.UseDefaultFiles(); // serves wwwroot/index.html (the built frontend) at "/"
app.UseStaticFiles();
// Uploaded photos (local storage) live here; the /uploads endpoint below serves them.
var uploadsDir = Path.GetFullPath(Path.Combine(app.Environment.ContentRootPath, "wwwroot", "uploads"));
Directory.CreateDirectory(uploadsDir);
app.UseAuthentication();
app.UseAuthorization();
app.UseRateLimiter();
app.UseMiddleware<StaffPermissionMiddleware>();

app.MapAuth();
app.MapPublic();
app.MapGuest();
app.MapInbox();
app.MapHost();
app.MapProvider();
app.MapAdmin();
app.MapFiles();
app.MapSupport();
app.MapVerification();
app.MapClaims();
app.MapChatSafety();
app.MapPayments();
app.MapHostFinance();
app.MapAdminOps();
app.MapGrowth();
app.MapSeo();
app.MapHub<NotificationHub>("/hubs/notifications");

// The React app is published into wwwroot. Unknown /api, /hubs and /uploads paths stay 404s;
// every other path returns index.html so client-side routes (/property/12, /admin, ...) work on refresh.
app.Map("/api/{**rest}", () => Results.NotFound());
app.Map("/hubs/{**rest}", () => Results.NotFound());
// Existing uploads are served here (a matched endpoint would stop the static-file middleware from serving them);
// a missing one is a 404 rather than the React app.
app.MapGet("/uploads/{**rest}", (string rest) =>
{
    var path = Path.GetFullPath(Path.Combine(uploadsDir, rest));
    if (!path.StartsWith(uploadsDir + Path.DirectorySeparatorChar) || !File.Exists(path)) return Results.NotFound();
    new Microsoft.AspNetCore.StaticFiles.FileExtensionContentTypeProvider().TryGetContentType(path, out var type);
    return Results.File(path, type ?? "application/octet-stream", enableRangeProcessing: true);
});
// Property pages get their own title/description/image tags so links shared on WhatsApp and X show a preview.
app.MapGet("/property/{id:guid}", SeoEndpoints.PropertyPage);
app.MapFallbackToFile("index.html");

app.Run();
