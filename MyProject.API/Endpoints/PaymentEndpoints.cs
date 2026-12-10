using System.Security.Claims;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using MyProject.API.Data;
using MyProject.API.Services;

namespace MyProject.API.Endpoints;

public record BankReferenceReq(string Reference);
public record DemoResultReq(bool Paid);
public record BankDecisionReq(bool Approved, string? Reason);

public static class PaymentEndpoints
{
    const int MaxReferenceLength = 80;
    const int AdminListSize = 100;
    static readonly string[] ReferenceFields = ["id", "invoice_id", "order_id", "payment_id"];

    /// <summary>The address gateways send guests back to: the configured site address, otherwise the site the guest is on.</summary>
    public static string BaseUrl(HttpContext http, IOptions<PaymentOptions> options) =>
        options.Value.PublicBaseUrl is { Length: > 0 } url ? url : http.Request.Headers.Origin.FirstOrDefault() ?? $"{http.Request.Scheme}://{http.Request.Host}";

    public static object View(Payment p, PaymentService payments) => new
    {
        p.Id, p.BookingId, bookingCode = p.Booking?.Code, propertyId = p.Booking?.PropertyId, p.Method, p.Provider, p.Amount, p.Currency, p.Status,
        p.RedirectUrl, p.TransferReference, p.ExpiresAt, p.PaidAt, p.FailureReason,
        bank = p.Provider == PaymentService.BankProvider ? new { payments.Bank.BankName, payments.Bank.AccountName, payments.Bank.Iban } : null,
    };

    static IEnumerable<string> References(JsonElement root)
    {
        foreach (var scope in new[] { root, root.TryGetProperty("data", out var data) ? data : default })
        {
            if (scope.ValueKind != JsonValueKind.Object) continue;
            foreach (var field in ReferenceFields)
                if (scope.TryGetProperty(field, out var value) && value.ValueKind == JsonValueKind.String) yield return value.GetString()!;
        }
    }

    public static void MapPayments(this WebApplication app)
    {
        app.MapGet("/api/payments/methods", (PaymentService payments) => payments.Methods());

        // Gateways only signal that something changed: the status is always read back from the gateway.
        app.MapPost("/api/payments/webhook/{provider}", async (string provider, HttpRequest request, AppDb db, PaymentService payments) =>
        {
            JsonDocument doc;
            try { doc = await JsonDocument.ParseAsync(request.Body); } catch (JsonException) { return Results.Ok(); }
            using (doc)
            {
                var references = References(doc.RootElement).Distinct().ToList();
                var found = await db.Payments.FirstOrDefaultAsync(p => p.Provider == provider && p.ProviderReference != null && references.Contains(p.ProviderReference));
                if (found != null) await payments.Sync(found);
            }
            return Results.Ok();
        });

        var g = app.MapGroup("/api/payments").RequireAuthorization();

        // Accepts a payment id, or a booking id to find that booking's latest payment.
        g.MapGet("/{id:guid}", async (Guid id, ClaimsPrincipal user, AppDb db, PaymentService payments) =>
        {
            var uid = user.UserId();
            var p = await db.Payments.Include(x => x.Booking).Where(x => x.GuestId == uid && (x.Id == id || x.BookingId == id)).OrderByDescending(x => x.CreatedAt).FirstOrDefaultAsync();
            if (p == null) return Results.NotFound();
            if (p.Status == PaymentStatus.Pending) await payments.Sync(p);
            return Results.Ok(View(p, payments));
        });

        // The guest came back without finishing, so the dates are released unless the gateway says it was paid.
        g.MapPost("/{id:guid}/abandon", async (Guid id, ClaimsPrincipal user, AppDb db, PaymentService payments) =>
        {
            var p = await db.Payments.Include(x => x.Booking).FirstOrDefaultAsync(x => x.Id == id && x.GuestId == user.UserId());
            if (p == null) return Results.NotFound();
            await payments.Sync(p);
            if (p.Status == PaymentStatus.Pending && p.Provider != PaymentService.BankProvider) await payments.MarkUnpaid(p, PaymentStatus.Failed, "cancelled", notifyGuest: false);
            return Results.Ok(View(p, payments));
        });

        g.MapPost("/{id:guid}/bank-reference", async (Guid id, BankReferenceReq r, ClaimsPrincipal user, AppDb db, PaymentService payments) =>
        {
            var p = await db.Payments.Include(x => x.Booking).FirstOrDefaultAsync(x => x.Id == id && x.GuestId == user.UserId());
            if (p == null) return Results.NotFound();
            var reference = (r.Reference ?? "").Trim();
            if (p.Provider != PaymentService.BankProvider || p.Status != PaymentStatus.Pending) return Results.BadRequest(new { error = "payment_closed" });
            if (reference.Length is 0 or > MaxReferenceLength) return Results.BadRequest(new { error = "reference_required" });
            p.TransferReference = reference;
            await db.SaveChangesAsync();
            return Results.Ok(View(p, payments));
        });

        // Only exists while simulating gateways on a developer machine.
        g.MapPost("/{id:guid}/demo", async (Guid id, DemoResultReq r, ClaimsPrincipal user, AppDb db, PaymentService payments) =>
        {
            if (!payments.DemoActive) return Results.NotFound();
            var p = await db.Payments.Include(x => x.Booking).FirstOrDefaultAsync(x => x.Id == id && x.GuestId == user.UserId() && x.Provider == "demo");
            if (p == null) return Results.NotFound();
            if (r.Paid) await payments.MarkPaid(p, p.ProviderReference, null);
            else await payments.MarkUnpaid(p, PaymentStatus.Failed, "declined", notifyGuest: false);
            return Results.Ok(View(p, payments));
        });

        var admin = app.MapGroup("/api/admin/payments").RequireAuthorization(pol => pol.RequireRole("Admin"));

        // Which gateway is ready, in test or live mode, and which key is still missing.
        admin.MapGet("/gateways", (PaymentService payments) => payments.Gateways());

        admin.MapGet("/", async (HttpContext http, int? page, int? pageSize, AppDb db, PaymentService payments, IOptions<PaymentOptions> options) =>
        {
            var site = BaseUrl(http, options).TrimEnd('/');
            object Gateway(string key, string name, string methods, bool linked, string[] settings) =>
                new { key, name, methods, linked, webhookUrl = key == PaymentService.BankProvider ? null : $"{site}/api/payments/webhook/{key}", settings };
            // Without ?page the latest AdminListSize payments, as before; with it one page and the total.
            var size = Math.Clamp(pageSize ?? 20, 1, 100);
            var all = db.Payments.OrderByDescending(p => p.CreatedAt).ThenBy(p => p.Id);
            var total = await db.Payments.CountAsync();
            var rows = await (page is { } pg ? all.Skip((Math.Max(pg, 1) - 1) * size).Take(size) : all.Take(AdminListSize))
                .Include(p => p.Booking).ThenInclude(b => b!.Guest).ToListAsync();
            return new
            {
                demo = payments.DemoActive,
                publicBaseUrl = options.Value.PublicBaseUrl,
                total,
                gateways = new[]
                {
                    Gateway("moyasar", "Moyasar", "بطاقة، مدى، Apple Pay", payments.Linked("moyasar") != null, ["Payments__Moyasar__SecretKey"]),
                    Gateway("tamara", "Tamara", "تمارا", payments.Linked("tamara") != null, ["Payments__Tamara__BaseUrl", "Payments__Tamara__ApiToken"]),
                    Gateway("tabby", "Tabby", "تابي", payments.Linked("tabby") != null, ["Payments__Tabby__SecretKey", "Payments__Tabby__MerchantCode"]),
                    Gateway(PaymentService.BankProvider, "تحويل بنكي", "تحويل بنكي", payments.BankLinked, ["Payments__Bank__BankName", "Payments__Bank__AccountName", "Payments__Bank__Iban"]),
                },
                items = rows.Select(p => new
                {
                    p.Id, p.Method, p.Provider, p.Amount, p.Status, p.TransferReference, p.ProviderReference, p.CreatedAt, p.PaidAt, p.ExpiresAt, p.RefundedAmount, p.RefundError, p.FailureReason,
                    booking = new { p.Booking!.Id, p.Booking.Code }, guest = new { p.Booking.Guest!.FullName, p.Booking.Guest.Phone },
                }),
            };
        });

        admin.MapPost("/{id:guid}/bank-decision", async (Guid id, BankDecisionReq r, ClaimsPrincipal user, AppDb db, PaymentService payments, AuditService audit) =>
        {
            var p = await db.Payments.Include(x => x.Booking).FirstOrDefaultAsync(x => x.Id == id && x.Provider == PaymentService.BankProvider);
            if (p == null) return Results.NotFound();
            if (p.Status != PaymentStatus.Pending) return Results.BadRequest(new { error = "payment_closed" });
            if (!r.Approved && string.IsNullOrWhiteSpace(r.Reason)) return Results.BadRequest(new { error = "reason_required" });
            if (r.Approved) await payments.MarkPaid(p, null, user.UserId());
            else await payments.MarkUnpaid(p, PaymentStatus.Failed, r.Reason!.Trim(), notifyGuest: true);
            audit.Log(r.Approved ? "payment.bank_approved" : "payment.bank_rejected", "Payment", p.Id, $"{p.Booking!.Code} · {p.Amount:0.##} ر.س", new { r.Reason });
            await db.SaveChangesAsync();
            return Results.Ok();
        });
    }
}
