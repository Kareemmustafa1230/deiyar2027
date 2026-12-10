using Microsoft.Extensions.Configuration;
using MyProject.API.Services;

namespace MyProject.Tests;

public class SocialAuthTests
{
    static SocialAuth Make(string key = "test-key-0123456789abcdef0123456789", string[]? appleIds = null) =>
        new(new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["Jwt:Key"] = key,
            ["Auth:Apple:ClientIds:0"] = appleIds?.FirstOrDefault(),
        }).Build());

    [Fact]
    public void Ticket_round_trips_the_identity()
    {
        var s = Make();
        var id = new SocialIdentity("google", "1234567890", "guest@example.com", "Guest Name");
        Assert.Equal(id, s.ReadTicket(s.CreateTicket(id)));
    }

    [Fact]
    public void Tampered_or_foreign_tickets_are_rejected()
    {
        var s = Make();
        var ticket = s.CreateTicket(new SocialIdentity("apple", "abc", null, null));
        var forged = Make().CreateTicket(new SocialIdentity("apple", "someone-else", null, null)).Split('.')[0] + "." + ticket.Split('.')[1];
        Assert.Null(s.ReadTicket(forged));
        Assert.Null(Make(key: "another-key-0123456789abcdef0123456").ReadTicket(ticket));
        Assert.Null(s.ReadTicket("not-a-ticket"));
        Assert.Null(s.ReadTicket(null));
    }

    [Fact]
    public async Task Unconfigured_provider_accepts_nothing()
    {
        var s = Make();
        Assert.Empty(s.ClientIds("google"));
        Assert.Null(await s.Validate("google", "eyJhbGciOiJSUzI1NiJ9.e30.x"));
    }
}
