using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using MyProject.API.Services;

namespace MyProject.Tests;

/// <summary>Each gateway turns on by itself once its keys are filled in, and tells the admin which key is missing.</summary>
public class GatewayReadinessTests
{
    sealed class NoHttp : IHttpClientFactory { public HttpClient CreateClient(string name) => new(); }

    static IOptions<PaymentOptions> Opts(Action<PaymentOptions> set)
    {
        var o = new PaymentOptions();
        set(o);
        return Options.Create(o);
    }

    [Fact]
    public void Gateways_without_keys_are_off_and_name_the_missing_setting()
    {
        var o = Opts(_ => { });
        var moyasar = new MoyasarGateway(new NoHttp(), o, NullLogger<MoyasarGateway>.Instance);
        var tamara = new TamaraGateway(new NoHttp(), o, NullLogger<TamaraGateway>.Instance);
        var tabby = new TabbyGateway(new NoHttp(), o, NullLogger<TabbyGateway>.Instance);

        Assert.False(moyasar.Linked);
        Assert.Equal(["Payments__Moyasar__SecretKey"], moyasar.MissingSettings);
        Assert.False(tamara.Linked);
        Assert.Equal(["Payments__Tamara__ApiToken"], tamara.MissingSettings);
        Assert.False(tabby.Linked);
        Assert.Equal(["Payments__Tabby__SecretKey", "Payments__Tabby__MerchantCode"], tabby.MissingSettings);
        Assert.Null(moyasar.Mode);
    }

    [Fact]
    public void Keys_turn_gateways_on_and_show_test_or_live()
    {
        var test = Opts(o =>
        {
            o.Moyasar.SecretKey = "sk_test_abc";
            o.Tamara.ApiToken = "token";
            o.Tabby.SecretKey = "sk_test_abc";
            o.Tabby.MerchantCode = "DEIYAR";
        });
        Assert.Equal("test", new MoyasarGateway(new NoHttp(), test, NullLogger<MoyasarGateway>.Instance).Mode);
        Assert.Equal("test", new TamaraGateway(new NoHttp(), test, NullLogger<TamaraGateway>.Instance).Mode);
        var tabby = new TabbyGateway(new NoHttp(), test, NullLogger<TabbyGateway>.Instance);
        Assert.True(tabby.Linked);
        Assert.Empty(tabby.MissingSettings);
        Assert.Equal("test", tabby.Mode);

        var live = Opts(o =>
        {
            o.Moyasar.SecretKey = "sk_live_abc";
            o.Tamara.BaseUrl = "https://api.tamara.co";
            o.Tamara.ApiToken = "token";
        });
        Assert.Equal("live", new MoyasarGateway(new NoHttp(), live, NullLogger<MoyasarGateway>.Instance).Mode);
        Assert.Equal("live", new TamaraGateway(new NoHttp(), live, NullLogger<TamaraGateway>.Instance).Mode);
    }

    [Fact]
    public void Tabby_needs_both_secret_key_and_merchant_code()
    {
        var o = Opts(x => x.Tabby.SecretKey = "sk_live_abc");
        var tabby = new TabbyGateway(new NoHttp(), o, NullLogger<TabbyGateway>.Instance);
        Assert.False(tabby.Linked);
        Assert.Equal(["Payments__Tabby__MerchantCode"], tabby.MissingSettings);
    }
}
