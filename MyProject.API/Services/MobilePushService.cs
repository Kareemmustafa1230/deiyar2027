using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text.Json;
using System.Threading.Channels;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.JsonWebTokens;
using Microsoft.IdentityModel.Tokens;
using MyProject.API.Data;

namespace MyProject.API.Services;

/// <summary>
/// Push notifications to the mobile apps through Firebase Cloud Messaging (HTTP v1).
/// Credentials: the Firebase service-account JSON, from Firebase:CredentialsJson (the whole file as one value, e.g. on the server)
/// or the file at Firebase:CredentialsFile (default App_Data/firebase-service-account.json, which is never committed or published).
/// The service account needs the "Firebase Cloud Messaging API Admin" role. Without credentials nothing is sent.
/// </summary>
public class MobilePushService(IConfiguration config, IWebHostEnvironment env, ILogger<MobilePushService> log)
{
    public record Message(Guid UserId, string Title, string Body, string? Link, string Type);

    readonly Channel<Message> queue = Channel.CreateBounded<Message>(new BoundedChannelOptions(2000) { FullMode = BoundedChannelFullMode.DropOldest });
    public void Enqueue(Guid userId, string title, string body, string? link, string type) => queue.Writer.TryWrite(new(userId, title, body, link, type));
    public ChannelReader<Message> Reader => queue.Reader;

    record Account(string ProjectId, string ClientEmail, string PrivateKey, string TokenUri);

    Account? _account;
    bool _loaded;
    string? _token;
    DateTime _tokenExpires;
    readonly SemaphoreSlim _lock = new(1, 1);

    /// <summary>The Firebase service account, or null when none is configured.</summary>
    Account? LoadAccount()
    {
        if (_loaded) return _account;
        _loaded = true;
        try
        {
            var json = config["Firebase:CredentialsJson"];
            if (string.IsNullOrWhiteSpace(json))
            {
                var path = config["Firebase:CredentialsFile"] is { Length: > 0 } p ? p : Path.Combine("App_Data", "firebase-service-account.json");
                if (!Path.IsPathRooted(path)) path = Path.Combine(env.ContentRootPath, path);
                if (!File.Exists(path)) { log.LogInformation("Mobile push is off: no Firebase service account"); return null; }
                json = File.ReadAllText(path);
            }
            var j = JsonDocument.Parse(json).RootElement;
            _account = new Account(j.GetProperty("project_id").GetString()!, j.GetProperty("client_email").GetString()!,
                j.GetProperty("private_key").GetString()!, j.TryGetProperty("token_uri", out var t) ? t.GetString()! : "https://oauth2.googleapis.com/token");
            log.LogInformation("Mobile push on for Firebase project {Project}", _account.ProjectId);
        }
        catch (Exception e) when (e is JsonException or KeyNotFoundException or IOException or InvalidOperationException)
        {
            log.LogWarning("Mobile push is off: the Firebase service account could not be read ({Kind})", e.GetType().Name);
        }
        return _account;
    }

    public bool Configured => LoadAccount() != null;
    public string? ProjectId => LoadAccount()?.ProjectId;

    /// <summary>Signs a JWT with the service account key and trades it for a one-hour Google access token (cached).</summary>
    async Task<string?> AccessToken(HttpClient http, CancellationToken ct)
    {
        var a = LoadAccount();
        if (a == null) return null;
        await _lock.WaitAsync(ct);
        try
        {
            if (_token != null && DateTime.UtcNow < _tokenExpires) return _token;
            using var rsa = RSA.Create();
            rsa.ImportFromPem(a.PrivateKey);
            var now = DateTime.UtcNow;
            var assertion = new JsonWebTokenHandler().CreateToken(new SecurityTokenDescriptor
            {
                Issuer = a.ClientEmail,
                Audience = a.TokenUri,
                IssuedAt = now,
                NotBefore = now,
                Expires = now.AddMinutes(55),
                Claims = new Dictionary<string, object> { ["scope"] = "https://www.googleapis.com/auth/firebase.messaging" },
                SigningCredentials = new SigningCredentials(new RsaSecurityKey(rsa.ExportParameters(true)), SecurityAlgorithms.RsaSha256),
            });
            using var res = await http.PostAsync(a.TokenUri, new FormUrlEncodedContent(new Dictionary<string, string>
            {
                ["grant_type"] = "urn:ietf:params:oauth:grant-type:jwt-bearer",
                ["assertion"] = assertion,
            }), ct);
            if (!res.IsSuccessStatusCode) { log.LogWarning("Firebase token request failed: {Status}", (int)res.StatusCode); return null; }
            var body = await res.Content.ReadFromJsonAsync<JsonElement>(ct);
            _token = body.GetProperty("access_token").GetString();
            _tokenExpires = DateTime.UtcNow.AddSeconds(body.TryGetProperty("expires_in", out var e) ? e.GetInt32() - 120 : 3000);
            return _token;
        }
        finally { _lock.Release(); }
    }

    public enum SendResult { Sent, InvalidToken, Failed, NotConfigured }

    /// <summary>Sends one notification to one device. The app opens [link] when the notification is tapped.</summary>
    public async Task<SendResult> Send(HttpClient http, string deviceToken, string title, string body, string? link, string type, CancellationToken ct = default)
    {
        var a = LoadAccount();
        var token = await AccessToken(http, ct);
        if (a == null || token == null) return SendResult.NotConfigured;
        using var req = new HttpRequestMessage(HttpMethod.Post, $"https://fcm.googleapis.com/v1/projects/{a.ProjectId}/messages:send");
        req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        req.Content = JsonContent.Create(new
        {
            message = new
            {
                token = deviceToken,
                notification = new { title, body },
                data = new Dictionary<string, string> { ["link"] = link ?? "", ["type"] = type },
                android = new { priority = "high", notification = new { sound = "default", channel_id = "deiyar_default" } },
                apns = new { payload = new { aps = new { sound = "default" } } },
            },
        });
        using var res = await http.SendAsync(req, ct);
        if (res.IsSuccessStatusCode) return SendResult.Sent;
        // The app was uninstalled or the token rotated: forget this device.
        if (res.StatusCode is HttpStatusCode.NotFound) return SendResult.InvalidToken;
        var text = await res.Content.ReadAsStringAsync(ct);
        if (text.Contains("UNREGISTERED") || text.Contains("registration-token-not-registered") || (res.StatusCode == HttpStatusCode.BadRequest && text.Contains("not a valid FCM registration token"))) return SendResult.InvalidToken;
        if (res.StatusCode == HttpStatusCode.Unauthorized) _token = null;
        log.LogWarning("FCM send failed: {Status} {Reason}", (int)res.StatusCode, text.Length > 300 ? text[..300] : text);
        return SendResult.Failed;
    }
}

/// <summary>Sends queued notifications to every registered device of the user, dropping tokens Firebase no longer knows.</summary>
public class MobilePushWorker(MobilePushService push, IServiceScopeFactory scopes, IHttpClientFactory httpFactory, ILogger<MobilePushWorker> log) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        await foreach (var m in push.Reader.ReadAllAsync(stoppingToken))
        {
            if (!push.Configured) continue;
            try
            {
                using var scope = scopes.CreateScope();
                var db = scope.ServiceProvider.GetRequiredService<AppDb>();
                var devices = await db.DeviceTokens.Where(d => d.UserId == m.UserId).ToListAsync(stoppingToken);
                if (devices.Count == 0) continue;
                var http = httpFactory.CreateClient();
                http.Timeout = TimeSpan.FromSeconds(20);
                foreach (var d in devices)
                {
                    var r = await push.Send(http, d.Token, m.Title, m.Body, m.Link, m.Type, stoppingToken);
                    if (r == MobilePushService.SendResult.InvalidToken) db.DeviceTokens.Remove(d);
                }
                await db.SaveChangesAsync(stoppingToken);
            }
            // An HTTP timeout is also an OperationCanceledException: only a real shutdown may end the loop,
            // otherwise one slow Firebase call would stop the worker and with it the whole server.
            catch (Exception e) when (!stoppingToken.IsCancellationRequested) { log.LogError(e, "Mobile push worker error"); }
        }
    }
}
