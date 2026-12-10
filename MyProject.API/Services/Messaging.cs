using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Net.Mail;
using System.Text;
using System.Threading.Channels;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using MyProject.API.Data;

namespace MyProject.API.Services;

/// <summary>Bound from the "Messaging" config section (Messaging__Sms__Provider, Messaging__WhatsApp__Token, ...).</summary>
public class MessagingOptions
{
    public SmsOptions Sms { get; set; } = new();
    public WhatsAppOptions WhatsApp { get; set; } = new();
    public EmailOptions Email { get; set; } = new();
}
public class SmsOptions
{
    /// <summary>unifonic | taqnyat | twilio. Empty: nothing is sent (codes only go to the server log).</summary>
    public string Provider { get; set; } = "";
    public string Sender { get; set; } = "Deiyar";
    public string UnifonicAppSid { get; set; } = "";
    public string TaqnyatToken { get; set; } = "";
    public string TwilioAccountSid { get; set; } = "";
    public string TwilioAuthToken { get; set; } = "";
    public string TwilioFrom { get; set; } = "";
}
public class WhatsAppOptions
{
    /// <summary>Meta WhatsApp Cloud API permanent token and the sending number's id.</summary>
    public string Token { get; set; } = "";
    public string PhoneNumberId { get; set; } = "";
    /// <summary>Approved "authentication" template that takes the code as its only parameter.</summary>
    public string OtpTemplate { get; set; } = "deiyar_otp";
    /// <summary>Approved "utility" template whose body is a single {{1}} parameter.</summary>
    public string NotifyTemplate { get; set; } = "deiyar_update";
    public string Language { get; set; } = "ar";
}
public class EmailOptions
{
    public string Host { get; set; } = "";
    public int Port { get; set; } = 587;
    public string User { get; set; } = "";
    public string Password { get; set; } = "";
    public string From { get; set; } = "";
    public string FromName { get; set; } = "ديار Deiyar";
    public bool UseSsl { get; set; } = true;
}

public static class Phones
{
    /// <summary>05xxxxxxxx → 9665xxxxxxxx (no plus), the form Saudi SMS providers and WhatsApp expect.</summary>
    public static string Intl(string phone)
    {
        var p = new string((phone ?? "").Where(char.IsDigit).ToArray());
        if (p.StartsWith("00")) p = p[2..];
        if (p.StartsWith("05")) p = "966" + p[1..];
        else if (p.StartsWith('5') && p.Length == 9) p = "966" + p;
        return p;
    }
}

public class SmsSender(IHttpClientFactory http, IOptions<MessagingOptions> options, ILogger<SmsSender> log)
{
    SmsOptions O => options.Value.Sms;
    public bool Linked => O.Provider switch
    {
        "unifonic" => O.UnifonicAppSid.Length > 0,
        "taqnyat" => O.TaqnyatToken.Length > 0,
        "twilio" => O.TwilioAccountSid.Length > 0 && O.TwilioAuthToken.Length > 0 && O.TwilioFrom.Length > 0,
        _ => false,
    };

    public async Task<bool> Send(string phone, string text)
    {
        if (!Linked) return false;
        var to = Phones.Intl(phone);
        var client = http.CreateClient();
        try
        {
            HttpResponseMessage res;
            switch (O.Provider)
            {
                case "unifonic":
                    res = await client.PostAsync("https://el.cloud.unifonic.com/rest/SMS/messages", new FormUrlEncodedContent(new Dictionary<string, string>
                    { ["AppSid"] = O.UnifonicAppSid, ["SenderID"] = O.Sender, ["Recipient"] = to, ["Body"] = text }));
                    break;
                case "taqnyat":
                    var tq = new HttpRequestMessage(HttpMethod.Post, "https://api.taqnyat.sa/v1/messages") { Content = JsonContent.Create(new { recipients = new[] { to }, body = text, sender = O.Sender }) };
                    tq.Headers.Authorization = new AuthenticationHeaderValue("Bearer", O.TaqnyatToken);
                    res = await client.SendAsync(tq);
                    break;
                default:
                    var tw = new HttpRequestMessage(HttpMethod.Post, $"https://api.twilio.com/2010-04-01/Accounts/{O.TwilioAccountSid}/Messages.json")
                    { Content = new FormUrlEncodedContent(new Dictionary<string, string> { ["To"] = "+" + to, ["From"] = O.TwilioFrom, ["Body"] = text }) };
                    tw.Headers.Authorization = new AuthenticationHeaderValue("Basic", Convert.ToBase64String(Encoding.UTF8.GetBytes($"{O.TwilioAccountSid}:{O.TwilioAuthToken}")));
                    res = await client.SendAsync(tw);
                    break;
            }
            using (res)
            {
                if (!res.IsSuccessStatusCode) log.LogWarning("SMS via {Provider} failed: {Status}", O.Provider, (int)res.StatusCode);
                return res.IsSuccessStatusCode;
            }
        }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException) { log.LogWarning("SMS via {Provider} unreachable", O.Provider); return false; }
    }
}

public class WhatsAppSender(IHttpClientFactory http, IOptions<MessagingOptions> options, ILogger<WhatsAppSender> log)
{
    WhatsAppOptions O => options.Value.WhatsApp;
    public bool Linked => O.Token.Length > 0 && O.PhoneNumberId.Length > 0;

    async Task<bool> Post(object payload)
    {
        if (!Linked) return false;
        var req = new HttpRequestMessage(HttpMethod.Post, $"https://graph.facebook.com/v21.0/{O.PhoneNumberId}/messages") { Content = JsonContent.Create(payload) };
        req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", O.Token);
        try
        {
            using var res = await http.CreateClient().SendAsync(req);
            if (!res.IsSuccessStatusCode) log.LogWarning("WhatsApp send failed: {Status}", (int)res.StatusCode);
            return res.IsSuccessStatusCode;
        }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException) { log.LogWarning("WhatsApp unreachable"); return false; }
    }

    public Task<bool> SendOtp(string phone, string code) => Post(new
    {
        messaging_product = "whatsapp", to = Phones.Intl(phone), type = "template",
        template = new
        {
            name = O.OtpTemplate, language = new { code = O.Language },
            components = new object[]
            {
                new { type = "body", parameters = new[] { new { type = "text", text = code } } },
                new { type = "button", sub_type = "url", index = "0", parameters = new[] { new { type = "text", text = code } } },
            },
        },
    });

    public Task<bool> SendUpdate(string phone, string text) => Post(new
    {
        messaging_product = "whatsapp", to = Phones.Intl(phone), type = "template",
        template = new { name = O.NotifyTemplate, language = new { code = O.Language }, components = new[] { new { type = "body", parameters = new[] { new { type = "text", text } } } } },
    });
}

public class EmailSender(IOptions<MessagingOptions> options, ILogger<EmailSender> log)
{
    EmailOptions O => options.Value.Email;
    public bool Linked => O.Host.Length > 0 && O.From.Length > 0;

    public async Task<bool> Send(string to, string subject, string html)
    {
        if (!Linked || string.IsNullOrWhiteSpace(to)) return false;
        try
        {
            using var smtp = new SmtpClient(O.Host, O.Port) { EnableSsl = O.UseSsl, Credentials = O.User.Length > 0 ? new NetworkCredential(O.User, O.Password) : null };
            using var msg = new MailMessage(new MailAddress(O.From, O.FromName), new MailAddress(to)) { Subject = subject, Body = html, IsBodyHtml = true, BodyEncoding = Encoding.UTF8, SubjectEncoding = Encoding.UTF8 };
            await smtp.SendMailAsync(msg);
            return true;
        }
        catch (Exception e) when (e is SmtpException or FormatException or InvalidOperationException) { log.LogWarning("Email to {Domain} failed: {Kind}", to.Split('@').LastOrDefault(), e.GetType().Name); return false; }
    }

    public static string Wrap(string title, string body, string? link) => $"""
        <div dir="rtl" style="font-family:Tahoma,Arial,sans-serif;max-width:560px;margin:auto;padding:24px;border:1px solid #e5e7eb;border-radius:16px">
          <div style="color:#4190b5;font-size:22px;font-weight:bold;margin-bottom:12px">ديار</div>
          <h2 style="margin:0 0 8px;color:#111">{WebUtility.HtmlEncode(title)}</h2>
          <p style="color:#444;line-height:1.8">{WebUtility.HtmlEncode(body)}</p>
          {(link != null ? $"<a href=\"{WebUtility.HtmlEncode(link)}\" style=\"display:inline-block;margin-top:12px;background:#4190b5;color:#fff;padding:10px 18px;border-radius:10px;text-decoration:none\">فتح في ديار</a>" : "")}
        </div>
        """;
}

/// <summary>An outside-the-app copy of a notification (SMS / WhatsApp / email), sent in the background so requests never wait on providers.</summary>
public record OutboundMessage(Guid UserId, string Title, string Body, string? Link, string Type);

public class OutboundQueue
{
    readonly Channel<OutboundMessage> channel = Channel.CreateBounded<OutboundMessage>(new BoundedChannelOptions(2000) { FullMode = BoundedChannelFullMode.DropOldest });
    public void Enqueue(OutboundMessage m) => channel.Writer.TryWrite(m);
    public IAsyncEnumerable<OutboundMessage> ReadAll(CancellationToken ct) => channel.Reader.ReadAllAsync(ct);
}

public class OutboundWorker(OutboundQueue queue, IServiceScopeFactory scopes, IConfiguration config, ILogger<OutboundWorker> log) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        await foreach (var m in queue.ReadAll(stoppingToken))
        {
            try
            {
                using var scope = scopes.CreateScope();
                var db = scope.ServiceProvider.GetRequiredService<AppDb>();
                var user = await db.Users.AsNoTracking().Where(u => u.Id == m.UserId && u.IsActive).Select(u => new { u.Phone, u.Email }).FirstOrDefaultAsync(stoppingToken);
                if (user == null) continue;
                var settings = await db.Settings.AsNoTracking().Where(s => s.Key.StartsWith("notify.")).ToDictionaryAsync(s => s.Key, s => s.Value, stoppingToken);
                bool On(string k) => settings.GetValueOrDefault(k, "true") is "true" or "1";
                var baseUrl = (config["Payments:PublicBaseUrl"] is { Length: > 0 } u ? u : config["PublicBaseUrl"] ?? "").TrimEnd('/');
                var link = m.Link != null && baseUrl.Length > 0 ? baseUrl + m.Link : null;
                var text = $"ديار: {m.Title}\n{m.Body}" + (link != null ? $"\n{link}" : "");

                var wa = scope.ServiceProvider.GetRequiredService<WhatsAppSender>();
                var sms = scope.ServiceProvider.GetRequiredService<SmsSender>();
                var sent = On("notify.whatsapp") && await wa.SendUpdate(user.Phone, $"{m.Title} — {m.Body}");
                if (!sent && On("notify.sms")) await sms.Send(user.Phone, text);
                if (On("notify.email") && user.Email is { Length: > 0 } email && !email.EndsWith(".test"))
                    await scope.ServiceProvider.GetRequiredService<EmailSender>().Send(email, m.Title, EmailSender.Wrap(m.Title, m.Body, link));
            }
            catch (Exception e) when (!stoppingToken.IsCancellationRequested) { log.LogError(e, "Outbound message failed"); }
        }
    }
}

/// <summary>Sends login codes: WhatsApp first when linked (cheaper and more read in KSA), SMS as fallback.</summary>
public class OtpSender(WhatsAppSender wa, SmsSender sms, AppDb db)
{
    public bool AnyLinked => wa.Linked || sms.Linked;
    public async Task<string?> Send(string phone, string code)
    {
        var channel = (await db.Settings.FindAsync("otpChannel"))?.Value ?? "whatsapp";
        if (channel != "sms" && await wa.SendOtp(phone, code)) return "whatsapp";
        if (await sms.Send(phone, $"رمز الدخول إلى ديار: {code}\nلا تشاركه مع أحد.")) return "sms";
        if (channel == "sms" && await wa.SendOtp(phone, code)) return "whatsapp";
        return null;
    }
}
