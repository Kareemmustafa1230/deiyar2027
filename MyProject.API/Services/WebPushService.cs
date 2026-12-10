using System.Net;
using System.Text.Json;
using System.Threading.Channels;
using Microsoft.EntityFrameworkCore;
using MyProject.API.Data;
using WP = WebPush;

namespace MyProject.API.Services;

/// <summary>
/// Browser push (works for the installed PWA on Android, desktop, and iOS 16.4+ home-screen apps).
/// VAPID keys come from Push__VapidPublicKey / Push__VapidPrivateKey, or are generated once and kept in Settings.
/// </summary>
public class WebPushService
{
    readonly Channel<(Guid user, string title, string body, string? link)> queue = Channel.CreateBounded<(Guid, string, string, string?)>(new BoundedChannelOptions(2000) { FullMode = BoundedChannelFullMode.DropOldest });
    public void Enqueue(Guid userId, string title, string body, string? link) => queue.Writer.TryWrite((userId, title, body, link));
    public ChannelReader<(Guid user, string title, string body, string? link)> Reader => queue.Reader;

    public static async Task<(string Public, string Private)> Keys(AppDb db, IConfiguration config)
    {
        if (config["Push:VapidPublicKey"] is { Length: > 0 } pub && config["Push:VapidPrivateKey"] is { Length: > 0 } priv) return (pub, priv);
        var s = await db.Settings.Where(x => x.Key == "push.vapidPublic" || x.Key == "push.vapidPrivate").ToDictionaryAsync(x => x.Key, x => x.Value);
        if (s.TryGetValue("push.vapidPublic", out var p) && s.TryGetValue("push.vapidPrivate", out var k) && p.Length > 0) return (p, k);
        var keys = WP.VapidHelper.GenerateVapidKeys();
        db.Settings.RemoveRange(db.Settings.Where(x => x.Key == "push.vapidPublic" || x.Key == "push.vapidPrivate"));
        db.Settings.Add(new Setting { Key = "push.vapidPublic", Value = keys.PublicKey });
        db.Settings.Add(new Setting { Key = "push.vapidPrivate", Value = keys.PrivateKey });
        await db.SaveChangesAsync();
        return (keys.PublicKey, keys.PrivateKey);
    }
}

public class WebPushWorker(WebPushService push, IServiceScopeFactory scopes, IConfiguration config, ILogger<WebPushWorker> log) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        var client = new WP.WebPushClient();
        await foreach (var (user, title, body, link) in push.Reader.ReadAllAsync(stoppingToken))
        {
            try
            {
                using var scope = scopes.CreateScope();
                var db = scope.ServiceProvider.GetRequiredService<AppDb>();
                var subs = await db.PushSubscriptions.Where(s => s.UserId == user).ToListAsync(stoppingToken);
                if (subs.Count == 0) continue;
                var (pub, priv) = await WebPushService.Keys(db, config);
                var vapid = new WP.VapidDetails(config["Push:Subject"] ?? "mailto:support@deiyar.sa", pub, priv);
                var payload = JsonSerializer.Serialize(new { title, body, link = link ?? "/" });
                foreach (var s in subs)
                {
                    try { await client.SendNotificationAsync(new WP.PushSubscription(s.Endpoint, s.P256dh, s.Auth), payload, vapid, stoppingToken); }
                    catch (WP.WebPushException e) when (e.StatusCode is HttpStatusCode.Gone or HttpStatusCode.NotFound) { db.PushSubscriptions.Remove(s); }
                    catch (WP.WebPushException e) { log.LogWarning("Push failed: {Status}", e.StatusCode); }
                }
                await db.SaveChangesAsync(stoppingToken);
            }
            catch (Exception e) when (!stoppingToken.IsCancellationRequested) { log.LogError(e, "Push worker error"); }
        }
    }
}
