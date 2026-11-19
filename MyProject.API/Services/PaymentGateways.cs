using System.Collections.Concurrent;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using MyProject.API.Data;

namespace MyProject.API.Services;

public enum GatewayStatus { Initiated, Paid, Failed, Cancelled, Expired, Refunded }

public record GatewayCheckout(string InvoiceId, string Url);
public record GatewayState(GatewayStatus Status, string? PaymentId, long AmountMinor, long FeeMinor, long RefundedMinor, string Currency, string? Failure);
public record GatewayRefundResult(bool Succeeded, string? Reference, string? Error);
public record GatewayWebhook(string EventId, string Type, string? InvoiceId);
public record CheckoutRequest(string Reference, long AmountMinor, string Currency, string Description, string CallbackUrl, string SuccessUrl, string BackUrl, DateTime ExpiresAt);

/// <summary>What the platform needs from a payment provider. Money always lands in the platform's own merchant account.</summary>
public interface IPaymentGateway
{
    string Name { get; }
    bool Configured { get; }
    IReadOnlyList<PaymentMethod> Methods { get; }
    Task<GatewayCheckout> CreateCheckout(CheckoutRequest request, CancellationToken ct = default);
    Task<GatewayState> Fetch(string invoiceId, CancellationToken ct = default);
    Task<GatewayRefundResult> Refund(string paymentId, long amountMinor, CancellationToken ct = default);
    /// <summary>Authenticates a webhook. Returns null when it did not come from the provider.</summary>
    GatewayWebhook? ParseWebhook(string body);
}

public static class GatewayMoney
{
    public static long ToMinor(decimal amount) => (long)Math.Round(amount * 100m, MidpointRounding.AwayFromZero);
    public static decimal FromMinor(long minor) => minor / 100m;
}

/// <summary>Used until real provider keys are configured: every payment is refused, so no booking can be confirmed without money.</summary>
public class UnconfiguredGateway : IPaymentGateway
{
    public string Name => "none";
    public bool Configured => false;
    public IReadOnlyList<PaymentMethod> Methods => [];
    public Task<GatewayCheckout> CreateCheckout(CheckoutRequest request, CancellationToken ct = default) => throw new InvalidOperationException("payments_not_configured");
    public Task<GatewayState> Fetch(string invoiceId, CancellationToken ct = default) => throw new InvalidOperationException("payments_not_configured");
    public Task<GatewayRefundResult> Refund(string paymentId, long amountMinor, CancellationToken ct = default) => Task.FromResult(new GatewayRefundResult(false, null, "payments_not_configured"));
    public GatewayWebhook? ParseWebhook(string body) => null;
}

/// <summary>Moyasar hosted invoices (mada, cards, Apple Pay). Keys come from Payments__Moyasar__SecretKey and Payments__Moyasar__WebhookSecret.</summary>
public class MoyasarGateway(HttpClient http, IConfiguration config) : IPaymentGateway
{
    static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    string SecretKey => config["Payments:Moyasar:SecretKey"] ?? "";
    string WebhookSecret => config["Payments:Moyasar:WebhookSecret"] ?? "";

    public string Name => "moyasar";
    public bool Configured => SecretKey.Length > 0 && WebhookSecret.Length > 0;
    public IReadOnlyList<PaymentMethod> Methods => [PaymentMethod.Card, PaymentMethod.ApplePay];

    HttpRequestMessage Request(HttpMethod method, string path, object? body = null)
    {
        var request = new HttpRequestMessage(method, "https://api.moyasar.com/v1/" + path);
        request.Headers.Authorization = new AuthenticationHeaderValue("Basic", Convert.ToBase64String(Encoding.UTF8.GetBytes(SecretKey + ":")));
        if (body != null) request.Content = JsonContent.Create(body);
        return request;
    }

    public async Task<GatewayCheckout> CreateCheckout(CheckoutRequest r, CancellationToken ct = default)
    {
        using var response = await http.SendAsync(Request(HttpMethod.Post, "invoices", new Dictionary<string, object>
        {
            ["amount"] = r.AmountMinor, ["currency"] = r.Currency, ["description"] = r.Description,
            ["callback_url"] = r.CallbackUrl, ["success_url"] = r.SuccessUrl, ["back_url"] = r.BackUrl,
            ["expired_at"] = r.ExpiresAt.ToString("O"), ["metadata"] = new Dictionary<string, string> { ["reference"] = r.Reference },
        }), ct);
        response.EnsureSuccessStatusCode();
        var invoice = await response.Content.ReadFromJsonAsync<JsonElement>(Json, ct);
        return new(invoice.GetProperty("id").GetString()!, invoice.GetProperty("url").GetString()!);
    }

    public async Task<GatewayState> Fetch(string invoiceId, CancellationToken ct = default)
    {
        using var response = await http.SendAsync(Request(HttpMethod.Get, $"invoices/{Uri.EscapeDataString(invoiceId)}"), ct);
        response.EnsureSuccessStatusCode();
        return MapInvoice(await response.Content.ReadFromJsonAsync<JsonElement>(Json, ct));
    }

    public static GatewayState MapInvoice(JsonElement invoice)
    {
        JsonElement? settled = null;
        if (invoice.TryGetProperty("payments", out var payments) && payments.ValueKind == JsonValueKind.Array)
            foreach (var p in payments.EnumerateArray())
                if (p.GetProperty("status").GetString() is "paid" or "captured" or "refunded") settled = p;
        var status = invoice.GetProperty("status").GetString() switch
        {
            "paid" => GatewayStatus.Paid,
            "refunded" => GatewayStatus.Refunded,
            "failed" => GatewayStatus.Failed,
            "canceled" or "voided" => GatewayStatus.Cancelled,
            "expired" => GatewayStatus.Expired,
            _ => GatewayStatus.Initiated,
        };
        long Minor(JsonElement e, string name) => e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.Number ? v.GetInt64() : 0;
        return new(status, settled?.GetProperty("id").GetString(), invoice.GetProperty("amount").GetInt64(),
            settled is { } a ? Minor(a, "fee") : 0, settled is { } b ? Minor(b, "refunded") : 0, invoice.GetProperty("currency").GetString() ?? "", null);
    }

    public async Task<GatewayRefundResult> Refund(string paymentId, long amountMinor, CancellationToken ct = default)
    {
        using var response = await http.SendAsync(Request(HttpMethod.Post, $"payments/{Uri.EscapeDataString(paymentId)}/refund", new { amount = amountMinor }), ct);
        return response.IsSuccessStatusCode ? new(true, paymentId, null) : new(false, null, $"gateway_http_{(int)response.StatusCode}");
    }

    public GatewayWebhook? ParseWebhook(string body)
    {
        if (WebhookSecret.Length == 0) return null;
        try
        {
            using var doc = JsonDocument.Parse(body);
            var root = doc.RootElement;
            var token = root.TryGetProperty("secret_token", out var t) ? t.GetString() ?? "" : "";
            if (!CryptographicOperations.FixedTimeEquals(SHA256.HashData(Encoding.UTF8.GetBytes(token)), SHA256.HashData(Encoding.UTF8.GetBytes(WebhookSecret)))) return null;
            var invoiceId = root.TryGetProperty("data", out var data) && data.TryGetProperty("invoice_id", out var i) ? i.GetString() : null;
            return new(root.GetProperty("id").GetString()!, root.GetProperty("type").GetString() ?? "", invoiceId);
        }
        catch (Exception e) when (e is JsonException or KeyNotFoundException or InvalidOperationException) { return null; }
    }
}

/// <summary>A local stand-in for the provider. It moves no money and cannot be enabled in production.</summary>
public class SandboxGateway(IConfiguration config) : IPaymentGateway
{
    public const string ProviderName = "sandbox";
    readonly ConcurrentDictionary<string, GatewayState> invoices = new();
    readonly ConcurrentDictionary<string, string> returnUrls = new();
    string BaseUrl => config["Payments:SandboxBaseUrl"] ?? "http://localhost:5188";

    public string Name => ProviderName;
    public bool Configured => true;
    public IReadOnlyList<PaymentMethod> Methods => [PaymentMethod.Card, PaymentMethod.ApplePay];
    public bool FailRefunds { get; set; }

    public Task<GatewayCheckout> CreateCheckout(CheckoutRequest r, CancellationToken ct = default)
    {
        var id = "sbx_" + Guid.NewGuid().ToString("N");
        invoices[id] = new(GatewayStatus.Initiated, null, r.AmountMinor, 0, 0, r.Currency, null);
        returnUrls[id] = r.SuccessUrl;
        return Task.FromResult(new GatewayCheckout(id, $"{BaseUrl}/api/payments/sandbox/{id}"));
    }

    public Task<GatewayState> Fetch(string invoiceId, CancellationToken ct = default) =>
        invoices.TryGetValue(invoiceId, out var state) ? Task.FromResult(state) : throw new KeyNotFoundException(invoiceId);

    public Task<GatewayRefundResult> Refund(string paymentId, long amountMinor, CancellationToken ct = default)
    {
        if (FailRefunds) return Task.FromResult(new GatewayRefundResult(false, null, "sandbox_refund_declined"));
        var entry = invoices.First(x => x.Value.PaymentId == paymentId);
        var refunded = entry.Value.RefundedMinor + amountMinor;
        invoices[entry.Key] = entry.Value with { RefundedMinor = refunded, Status = refunded >= entry.Value.AmountMinor ? GatewayStatus.Refunded : GatewayStatus.Paid };
        return Task.FromResult(new GatewayRefundResult(true, "sbx_refund_" + Guid.NewGuid().ToString("N")[..12], null));
    }

    public GatewayWebhook? ParseWebhook(string body)
    {
        try
        {
            using var doc = JsonDocument.Parse(body);
            var root = doc.RootElement;
            var expected = config["Payments:SandboxWebhookSecret"] ?? "sandbox-webhook-secret";
            if (root.GetProperty("secret_token").GetString() != expected) return null;
            return new(root.GetProperty("id").GetString()!, root.GetProperty("type").GetString() ?? "", root.GetProperty("invoice_id").GetString());
        }
        catch (Exception e) when (e is JsonException or KeyNotFoundException or InvalidOperationException) { return null; }
    }

    public void Settle(string invoiceId, GatewayStatus status, long feeMinor = 0, long? amountMinor = null)
    {
        var state = invoices[invoiceId];
        invoices[invoiceId] = state with { Status = status, PaymentId = status == GatewayStatus.Paid ? "sbx_pay_" + invoiceId[4..16] : state.PaymentId, FeeMinor = feeMinor, AmountMinor = amountMinor ?? state.AmountMinor };
    }

    public string? ReturnUrl(string invoiceId) => returnUrls.GetValueOrDefault(invoiceId);
}
