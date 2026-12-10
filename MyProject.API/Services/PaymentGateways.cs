using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using Microsoft.Extensions.Options;
using MyProject.API.Data;

namespace MyProject.API.Services;

/// <summary>Bound from the "Payments" config section (Payments__Moyasar__SecretKey etc. on the server).</summary>
public class PaymentOptions
{
    /// <summary>The site's public address, used for gateway return links and webhooks. Empty: the address the guest is on.</summary>
    public string PublicBaseUrl { get; set; } = "";
    /// <summary>Simulates every gateway that has no keys yet. No money moves; never turn on for real customers.</summary>
    public bool DemoMode { get; set; }
    public MoyasarOptions Moyasar { get; set; } = new();
    public TamaraOptions Tamara { get; set; } = new();
    public TabbyOptions Tabby { get; set; } = new();
    public BankOptions Bank { get; set; } = new();
}
/// <summary>Moyasar dashboard → Settings → API Keys: the secret key (sk_test_… for testing, sk_live_… for real payments).</summary>
public class MoyasarOptions { public string BaseUrl { get; set; } = "https://api.moyasar.com/v1"; public string SecretKey { get; set; } = ""; }

/// <summary>Tamara partner portal → API token. BaseUrl: https://api-sandbox.tamara.co for testing, https://api.tamara.co for real payments.</summary>
public class TamaraOptions { public string BaseUrl { get; set; } = "https://api-sandbox.tamara.co"; public string ApiToken { get; set; } = ""; }

/// <summary>
/// Tabby merchant dashboard → API keys (sk_test_… / sk_live_…) and the merchant code Tabby gives you for Saudi Arabia.
/// PublicKey (pk_…) is optional: when set it is used to create the checkout session, as some Tabby accounts require.
/// </summary>
public class TabbyOptions
{
    public string BaseUrl { get; set; } = "https://api.tabby.ai";
    public string SecretKey { get; set; } = "";
    public string PublicKey { get; set; } = "";
    public string MerchantCode { get; set; } = "";
}
public class BankOptions { public string BankName { get; set; } = ""; public string AccountName { get; set; } = ""; public string Iban { get; set; } = ""; }

public record GatewayStart(bool Ok, string? Reference = null, string? RedirectUrl = null, string? Error = null);
public record GatewayCheck(PaymentStatus Status, string? PaymentId = null);
public record CheckoutContext(Payment Payment, Booking Booking, Property Property, User Guest, string BaseUrl)
{
    public string ReturnUrl(string outcome = "") => $"{BaseUrl.TrimEnd('/')}/payment/{Payment.Id}{(outcome.Length > 0 ? "?" + outcome : "")}";
    public string WebhookUrl(string provider) => $"{BaseUrl.TrimEnd('/')}/api/payments/webhook/{provider}";
    /// <summary>The property's city in English, as the BNPL providers expect.</summary>
    public string CityName => Property.City?.NameEn is { Length: > 0 } en ? en : "Riyadh";
}

/// <summary>A payment provider. The status is always read back from the provider, never trusted from a redirect or webhook body.</summary>
public interface IPaymentGateway
{
    string Key { get; }
    IReadOnlyList<PaymentMethod> Methods { get; }
    bool Linked { get; }
    /// <summary>Settings still empty (shown to admins so they know which key to paste). Empty once linked.</summary>
    IReadOnlyList<string> MissingSettings { get; }
    /// <summary>"test" or "live", judged from the key or address in use; null when not linked.</summary>
    string? Mode { get; }
    Task<GatewayStart> Start(CheckoutContext c);
    Task<GatewayCheck> Check(Payment p);
    /// <summary>Returns null on success, otherwise an error code.</summary>
    Task<string?> Refund(Payment p, decimal amount);
}

static class Http
{
    public static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    public static long Halalas(decimal sar) => (long)Math.Round(sar * 100m, MidpointRounding.AwayFromZero);
    public static string? Str(this JsonElement e, string name) => e.ValueKind == JsonValueKind.Object && e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;
    public static (string first, string last) SplitName(string full)
    {
        var parts = (full ?? "").Trim().Split(' ', 2, StringSplitOptions.RemoveEmptyEntries);
        return (parts.ElementAtOrDefault(0) ?? "Guest", parts.ElementAtOrDefault(1) ?? "-");
    }
    /// <summary>05xxxxxxxx → +9665xxxxxxxx</summary>
    public static string E164(string phone) => phone.StartsWith('+') ? phone : phone.StartsWith("05") ? "+966" + phone[1..] : phone.StartsWith("966") ? "+" + phone : phone;
}

/// <summary>Moyasar hosted invoices: cards, mada, Apple Pay and STC Pay on one page.</summary>
public class MoyasarGateway(IHttpClientFactory http, IOptions<PaymentOptions> options, ILogger<MoyasarGateway> log) : IPaymentGateway
{
    MoyasarOptions O => options.Value.Moyasar;
    public string Key => "moyasar";
    public IReadOnlyList<PaymentMethod> Methods => [PaymentMethod.Card, PaymentMethod.ApplePay];
    public bool Linked => O.SecretKey.Length > 0;
    public IReadOnlyList<string> MissingSettings => Linked ? [] : ["Payments__Moyasar__SecretKey"];
    public string? Mode => !Linked ? null : O.SecretKey.StartsWith("sk_live_") ? "live" : "test";

    HttpRequestMessage Req(HttpMethod m, string path, object? body = null)
    {
        var r = new HttpRequestMessage(m, $"{O.BaseUrl.TrimEnd('/')}/{path}");
        r.Headers.Authorization = new AuthenticationHeaderValue("Basic", Convert.ToBase64String(Encoding.UTF8.GetBytes(O.SecretKey + ":")));
        if (body != null) r.Content = JsonContent.Create(body);
        return r;
    }

    public async Task<GatewayStart> Start(CheckoutContext c)
    {
        using var res = await http.CreateClient().SendAsync(Req(HttpMethod.Post, "invoices", new Dictionary<string, object>
        {
            ["amount"] = Http.Halalas(c.Payment.Amount), ["currency"] = c.Payment.Currency,
            ["description"] = $"Deiyar booking {c.Booking.Code}",
            ["callback_url"] = c.WebhookUrl(Key), ["success_url"] = c.ReturnUrl(), ["back_url"] = c.ReturnUrl("cancelled=1"),
            ["expired_at"] = c.Payment.ExpiresAt.ToString("O"),
            ["metadata"] = new Dictionary<string, string> { ["payment_id"] = c.Payment.Id.ToString(), ["booking"] = c.Booking.Code },
        }));
        if (!res.IsSuccessStatusCode) { log.LogWarning("Moyasar invoice failed: {Status}", (int)res.StatusCode); return new(false, Error: "gateway_error"); }
        var inv = await res.Content.ReadFromJsonAsync<JsonElement>(Http.Json);
        return new(true, inv.Str("id"), inv.Str("url"));
    }

    public async Task<GatewayCheck> Check(Payment p)
    {
        using var res = await http.CreateClient().SendAsync(Req(HttpMethod.Get, $"invoices/{Uri.EscapeDataString(p.ProviderReference!)}"));
        if (!res.IsSuccessStatusCode) return new(PaymentStatus.Pending);
        var inv = await res.Content.ReadFromJsonAsync<JsonElement>(Http.Json);
        // The invoice must be for exactly what we asked; anything else stays pending for a person to look at.
        if (inv.TryGetProperty("amount", out var amt) && amt.GetInt64() != Http.Halalas(p.Amount)) return new(PaymentStatus.Pending);
        string? paymentId = null;
        if (inv.TryGetProperty("payments", out var pays) && pays.ValueKind == JsonValueKind.Array)
            foreach (var x in pays.EnumerateArray()) if (x.Str("status") is "paid" or "captured" or "refunded") paymentId = x.Str("id");
        return inv.Str("status") switch
        {
            "paid" => new(PaymentStatus.Paid, paymentId),
            "refunded" => new(PaymentStatus.Refunded, paymentId),
            "failed" => new(PaymentStatus.Failed),
            "expired" or "canceled" or "voided" => new(PaymentStatus.Expired),
            _ => new(PaymentStatus.Pending),
        };
    }

    public async Task<string?> Refund(Payment p, decimal amount)
    {
        if (p.ProviderPaymentId == null) return "no_payment_id";
        using var res = await http.CreateClient().SendAsync(Req(HttpMethod.Post, $"payments/{Uri.EscapeDataString(p.ProviderPaymentId)}/refund", new { amount = Http.Halalas(amount) }));
        return res.IsSuccessStatusCode ? null : $"moyasar_{(int)res.StatusCode}";
    }
}

/// <summary>Tamara pay-in-installments: checkout session → approved order → authorise → capture.</summary>
public class TamaraGateway(IHttpClientFactory http, IOptions<PaymentOptions> options, ILogger<TamaraGateway> log) : IPaymentGateway
{
    TamaraOptions O => options.Value.Tamara;
    public string Key => "tamara";
    public IReadOnlyList<PaymentMethod> Methods => [PaymentMethod.Tamara];
    public bool Linked => O.ApiToken.Length > 0;
    public IReadOnlyList<string> MissingSettings => Linked ? [] : ["Payments__Tamara__ApiToken"];
    public string? Mode => !Linked ? null : O.BaseUrl.Contains("sandbox") ? "test" : "live";

    HttpRequestMessage Req(HttpMethod m, string path, object? body = null)
    {
        var r = new HttpRequestMessage(m, $"{O.BaseUrl.TrimEnd('/')}/{path}");
        r.Headers.Authorization = new AuthenticationHeaderValue("Bearer", O.ApiToken);
        if (body != null) r.Content = JsonContent.Create(body);
        return r;
    }
    static object Money(decimal v) => new { amount = v, currency = "SAR" };

    public async Task<GatewayStart> Start(CheckoutContext c)
    {
        if (string.IsNullOrWhiteSpace(c.Guest.Email)) return new(false, Error: "email_required");
        var (first, last) = Http.SplitName(c.Guest.FullName);
        var b = c.Booking;
        using var res = await http.CreateClient().SendAsync(Req(HttpMethod.Post, "checkout", new
        {
            order_reference_id = c.Payment.Id.ToString(), order_number = b.Code, total_amount = Money(c.Payment.Amount),
            description = $"Deiyar booking {b.Code}", country_code = "SA", payment_type = "PAY_BY_INSTALMENTS", locale = "ar_SA",
            items = new[] { new { reference_id = b.PropertyId.ToString(), type = "Digital", name = c.Property.Title, sku = c.Property.Code, quantity = 1, total_amount = Money(c.Payment.Amount) } },
            consumer = new { first_name = first, last_name = last, phone_number = Http.E164(c.Guest.Phone), email = c.Guest.Email },
            shipping_address = new { first_name = first, last_name = last, line1 = c.Property.Address, city = c.CityName, country_code = "SA" },
            tax_amount = Money(b.Vat), shipping_amount = Money(0),
            merchant_url = new { success = c.ReturnUrl(), failure = c.ReturnUrl("cancelled=1"), cancel = c.ReturnUrl("cancelled=1"), notification = c.WebhookUrl(Key) },
        }));
        if (!res.IsSuccessStatusCode) { log.LogWarning("Tamara checkout failed: {Status}", (int)res.StatusCode); return new(false, Error: "gateway_error"); }
        var j = await res.Content.ReadFromJsonAsync<JsonElement>(Http.Json);
        return new(true, j.Str("order_id"), j.Str("checkout_url"));
    }

    public async Task<GatewayCheck> Check(Payment p)
    {
        using var res = await http.CreateClient().SendAsync(Req(HttpMethod.Get, $"orders/{Uri.EscapeDataString(p.ProviderReference!)}"));
        if (!res.IsSuccessStatusCode) return new(PaymentStatus.Pending);
        var j = await res.Content.ReadFromJsonAsync<JsonElement>(Http.Json);
        var status = j.Str("status");
        if (status == "approved")
        {
            // Approved by the customer: authorise, then capture the full amount. Anything short of that stays pending and is read again later.
            using var auth = await http.CreateClient().SendAsync(Req(HttpMethod.Post, $"orders/{p.ProviderReference}/authorise"));
            if (!auth.IsSuccessStatusCode) { log.LogWarning("Tamara authorise failed: {Status}", (int)auth.StatusCode); return new(PaymentStatus.Pending); }
            using var cap = await http.CreateClient().SendAsync(Req(HttpMethod.Post, "payments/capture", new { order_id = p.ProviderReference, total_amount = Money(p.Amount), shipping_info = new { shipped_at = DateTime.UtcNow.ToString("O"), shipping_company = "N/A" } }));
            return cap.IsSuccessStatusCode ? new(PaymentStatus.Paid, p.ProviderReference) : new(PaymentStatus.Pending);
        }
        return status switch
        {
            "authorised" or "fully_captured" or "partially_captured" => new(PaymentStatus.Paid, p.ProviderReference),
            "fully_refunded" => new(PaymentStatus.Refunded, p.ProviderReference),
            "declined" or "expired" or "canceled" => new(PaymentStatus.Failed),
            _ => new(PaymentStatus.Pending),
        };
    }

    public async Task<string?> Refund(Payment p, decimal amount)
    {
        using var res = await http.CreateClient().SendAsync(Req(HttpMethod.Post, $"payments/simplified-refund/{p.ProviderReference}", new { total_amount = Money(amount), comment = "Booking cancellation" }));
        return res.IsSuccessStatusCode ? null : $"tamara_{(int)res.StatusCode}";
    }
}

/// <summary>Tabby pay-later: checkout session → AUTHORIZED payment → capture.</summary>
public class TabbyGateway(IHttpClientFactory http, IOptions<PaymentOptions> options, ILogger<TabbyGateway> log) : IPaymentGateway
{
    TabbyOptions O => options.Value.Tabby;
    public string Key => "tabby";
    public IReadOnlyList<PaymentMethod> Methods => [PaymentMethod.Tabby];
    public bool Linked => O.SecretKey.Length > 0 && O.MerchantCode.Length > 0;
    public IReadOnlyList<string> MissingSettings =>
        [.. new[] { ("Payments__Tabby__SecretKey", O.SecretKey), ("Payments__Tabby__MerchantCode", O.MerchantCode) }.Where(x => x.Item2.Length == 0).Select(x => x.Item1)];
    public string? Mode => !Linked ? null : O.SecretKey.StartsWith("sk_test_") ? "test" : "live";

    HttpRequestMessage Req(HttpMethod m, string path, object? body = null, bool checkout = false)
    {
        var r = new HttpRequestMessage(m, $"{O.BaseUrl.TrimEnd('/')}/{path}");
        r.Headers.Authorization = new AuthenticationHeaderValue("Bearer", checkout && O.PublicKey.Length > 0 ? O.PublicKey : O.SecretKey);
        if (body != null) r.Content = JsonContent.Create(body);
        return r;
    }

    public async Task<GatewayStart> Start(CheckoutContext c)
    {
        if (string.IsNullOrWhiteSpace(c.Guest.Email)) return new(false, Error: "email_required");
        var b = c.Booking;
        using var res = await http.CreateClient().SendAsync(Req(HttpMethod.Post, "api/v2/checkout", new
        {
            payment = new
            {
                amount = c.Payment.Amount.ToString("0.00"), currency = "SAR", description = $"Deiyar booking {b.Code}",
                buyer = new { phone = Http.E164(c.Guest.Phone), email = c.Guest.Email, name = c.Guest.FullName },
                order = new { reference_id = c.Payment.Id.ToString(), items = new[] { new { title = c.Property.Title, quantity = 1, unit_price = c.Payment.Amount.ToString("0.00"), category = "Travel" } } },
                buyer_history = new { registered_since = c.Guest.CreatedAt.ToString("O"), loyalty_level = 0 },
                shipping_address = new { city = c.CityName, address = c.Property.Address, zip = "00000" },
            },
            lang = "ar", merchant_code = O.MerchantCode,
            merchant_urls = new { success = c.ReturnUrl(), cancel = c.ReturnUrl("cancelled=1"), failure = c.ReturnUrl("cancelled=1") },
        }, checkout: true));
        if (!res.IsSuccessStatusCode) { log.LogWarning("Tabby checkout failed: {Status}", (int)res.StatusCode); return new(false, Error: "gateway_error"); }
        var j = await res.Content.ReadFromJsonAsync<JsonElement>(Http.Json);
        if (j.Str("status") == "rejected") return new(false, Error: "tabby_rejected");
        var url = j.TryGetProperty("configuration", out var cfg) && cfg.TryGetProperty("available_products", out var ap) && ap.TryGetProperty("installments", out var inst)
            && inst.ValueKind == JsonValueKind.Array && inst.GetArrayLength() > 0 ? inst[0].Str("web_url") : null;
        var paymentId = j.TryGetProperty("payment", out var pay) ? pay.Str("id") : null;
        return url == null ? new(false, Error: "tabby_rejected") : new(true, paymentId, url);
    }

    public async Task<GatewayCheck> Check(Payment p)
    {
        using var res = await http.CreateClient().SendAsync(Req(HttpMethod.Get, $"api/v2/payments/{Uri.EscapeDataString(p.ProviderReference!)}"));
        if (!res.IsSuccessStatusCode) return new(PaymentStatus.Pending);
        var j = await res.Content.ReadFromJsonAsync<JsonElement>(Http.Json);
        switch (j.Str("status"))
        {
            case "AUTHORIZED":
                using (var cap = await http.CreateClient().SendAsync(Req(HttpMethod.Post, $"api/v2/payments/{p.ProviderReference}/captures", new { amount = p.Amount.ToString("0.00") })))
                    return cap.IsSuccessStatusCode ? new(PaymentStatus.Paid, p.ProviderReference) : new(PaymentStatus.Pending);
            case "CLOSED": return new(PaymentStatus.Paid, p.ProviderReference);
            case "REJECTED": case "EXPIRED": return new(PaymentStatus.Failed);
            default: return new(PaymentStatus.Pending);
        }
    }

    public async Task<string?> Refund(Payment p, decimal amount)
    {
        using var res = await http.CreateClient().SendAsync(Req(HttpMethod.Post, $"api/v2/payments/{p.ProviderReference}/refunds", new { amount = amount.ToString("0.00") }));
        return res.IsSuccessStatusCode ? null : $"tabby_{(int)res.StatusCode}";
    }
}

/// <summary>Stand-in for any gateway without keys while Payments:DemoMode is on. The guest picks "paid" or "declined" on /payment/demo.</summary>
public class DemoGateway : IPaymentGateway
{
    public string Key => "demo";
    public IReadOnlyList<PaymentMethod> Methods => [PaymentMethod.Card, PaymentMethod.ApplePay, PaymentMethod.Tamara, PaymentMethod.Tabby];
    public bool Linked => false;
    public IReadOnlyList<string> MissingSettings => [];
    public string? Mode => null;
    public Task<GatewayStart> Start(CheckoutContext c) =>
        Task.FromResult(new GatewayStart(true, "demo_" + c.Payment.Id.ToString("N")[..12], $"{c.BaseUrl.TrimEnd('/')}/payment/demo/{c.Payment.Id}"));
    public Task<GatewayCheck> Check(Payment p) => Task.FromResult(new GatewayCheck(p.Status, p.ProviderPaymentId));
    public Task<string?> Refund(Payment p, decimal amount) => Task.FromResult<string?>(null);
}
