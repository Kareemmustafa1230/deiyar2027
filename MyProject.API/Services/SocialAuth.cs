using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.IdentityModel.JsonWebTokens;
using Microsoft.IdentityModel.Protocols;
using Microsoft.IdentityModel.Protocols.OpenIdConnect;
using Microsoft.IdentityModel.Tokens;

namespace MyProject.API.Services;

/// <summary>Who a Google or Apple ID token belongs to.</summary>
public record SocialIdentity(string Provider, string Subject, string? Email, string? Name);

/// <summary>
/// Checks ID tokens from Google Sign-In and Sign in with Apple against each provider's published keys.
/// Accepted client IDs come from settings: Auth:Google:ClientIds and Auth:Apple:ClientIds (iOS bundle id, web service id).
/// </summary>
public class SocialAuth(IConfiguration config)
{
    static readonly ConfigurationManager<OpenIdConnectConfiguration> GoogleOidc = new(
        "https://accounts.google.com/.well-known/openid-configuration", new OpenIdConnectConfigurationRetriever(), new HttpDocumentRetriever());
    static readonly ConfigurationManager<OpenIdConnectConfiguration> AppleOidc = new(
        "https://appleid.apple.com/.well-known/openid-configuration", new OpenIdConnectConfigurationRetriever(), new HttpDocumentRetriever());

    /// <summary>How long the guest has to confirm a phone number after signing in with Google or Apple.</summary>
    static readonly TimeSpan TicketLifetime = TimeSpan.FromMinutes(20);

    public string[] ClientIds(string provider) =>
        config.GetSection($"Auth:{(provider == "google" ? "Google" : "Apple")}:ClientIds").Get<string[]>()?.Where(s => s.Length > 0).ToArray() ?? [];

    /// <summary>Returns the identity, or null when the token is invalid, expired or for another app.</summary>
    public async Task<SocialIdentity?> Validate(string provider, string idToken)
    {
        var audiences = ClientIds(provider);
        if (audiences.Length == 0 || string.IsNullOrWhiteSpace(idToken)) return null;
        var oidc = await (provider == "google" ? GoogleOidc : AppleOidc).GetConfigurationAsync(CancellationToken.None);
        var result = await new JsonWebTokenHandler().ValidateTokenAsync(idToken, new TokenValidationParameters
        {
            ValidIssuers = provider == "google" ? ["https://accounts.google.com", "accounts.google.com"] : ["https://appleid.apple.com"],
            ValidAudiences = audiences,
            IssuerSigningKeys = oidc.SigningKeys,
            ValidateLifetime = true,
        });
        if (!result.IsValid) return null;
        var c = result.Claims;
        var sub = c.TryGetValue("sub", out var s) ? s?.ToString() : null;
        if (string.IsNullOrEmpty(sub)) return null;
        // Only trust an email the provider has verified (Apple always verifies; Google says so in email_verified).
        var emailVerified = provider == "apple" || (c.TryGetValue("email_verified", out var v) && (v is true || v?.ToString() == "true"));
        var email = emailVerified && c.TryGetValue("email", out var e) ? e?.ToString() : null;
        var name = c.TryGetValue("name", out var n) ? n?.ToString() : null;
        return new SocialIdentity(provider, sub, email, name);
    }

    /// <summary>Signed, short-lived note that this Google/Apple account still has to be linked to a phone number.</summary>
    public string CreateTicket(SocialIdentity id)
    {
        var payload = JsonSerializer.SerializeToUtf8Bytes(new TicketData(id.Provider, id.Subject, id.Email, id.Name, DateTime.UtcNow.Add(TicketLifetime)));
        var body = Base64UrlEncoder.Encode(payload);
        return $"{body}.{Sign(body)}";
    }

    public SocialIdentity? ReadTicket(string? ticket)
    {
        var parts = (ticket ?? "").Split('.');
        if (parts.Length != 2) return null;
        if (!CryptographicOperations.FixedTimeEquals(Encoding.ASCII.GetBytes(Sign(parts[0])), Encoding.ASCII.GetBytes(parts[1]))) return null;
        try
        {
            var t = JsonSerializer.Deserialize<TicketData>(Base64UrlEncoder.DecodeBytes(parts[0]));
            if (t == null || t.ExpiresAt < DateTime.UtcNow) return null;
            return new SocialIdentity(t.Provider, t.Subject, t.Email, t.Name);
        }
        catch (Exception) { return null; }
    }

    string Sign(string body)
    {
        using var h = new HMACSHA256(Encoding.UTF8.GetBytes("social-ticket:" + config["Jwt:Key"]));
        return Base64UrlEncoder.Encode(h.ComputeHash(Encoding.ASCII.GetBytes(body)));
    }

    record TicketData(string Provider, string Subject, string? Email, string? Name, DateTime ExpiresAt);
}
