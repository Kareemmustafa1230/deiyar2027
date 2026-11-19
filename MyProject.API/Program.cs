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

builder.Services.AddOpenApi();
builder.Services.AddDbContext<AppDb>(o => o.UseNpgsql(builder.Configuration.GetConnectionString("Default"), x => x.UseNetTopologySuite()));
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
builder.Services.AddSingleton<IFileStorage, LocalFileStorage>();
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
                ? await db.Users.AsNoTracking().Where(u => u.Id == uid).Select(u => new { u.IsActive, u.DeletedAt, u.Role }).FirstOrDefaultAsync()
                : null;
            if (user == null || !user.IsActive || user.DeletedAt != null) { ctx.Fail("account_disabled"); return; }
            var identity = (System.Security.Claims.ClaimsIdentity)ctx.Principal!.Identity!;
            foreach (var c in identity.FindAll(System.Security.Claims.ClaimTypes.Role).ToList()) identity.RemoveClaim(c);
            identity.AddClaim(new System.Security.Claims.Claim(System.Security.Claims.ClaimTypes.Role, user.Role.ToString()));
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
    await scope.ServiceProvider.GetRequiredService<LedgerService>().Backfill();
}

if (app.Environment.IsDevelopment()) app.MapOpenApi();

app.UseCors();
app.UseDefaultFiles(); // serves wwwroot/index.html (the built frontend) at "/"
app.UseStaticFiles();
app.UseAuthentication();
app.UseAuthorization();

app.MapAuth();
app.MapPublic();
app.MapGuest();
app.MapHost();
app.MapProvider();
app.MapAdmin();
app.MapFiles();
app.MapSupport();
app.MapVerification();
app.MapClaims();
app.MapChatSafety();
app.MapPayments();
app.MapAdminOps();
app.MapHub<NotificationHub>("/hubs/notifications");

// The React app is published into wwwroot. Unknown /api, /hubs and /uploads paths stay 404s;
// every other path returns index.html so client-side routes (/property/12, /admin, ...) work on refresh.
app.Map("/api/{**rest}", () => Results.NotFound());
app.Map("/hubs/{**rest}", () => Results.NotFound());
app.Map("/uploads/{**rest}", () => Results.NotFound());
app.MapFallbackToFile("index.html");

app.Run();
