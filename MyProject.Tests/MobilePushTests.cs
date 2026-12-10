using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Logging.Abstractions;
using MyProject.API.Services;

namespace MyProject.Tests;

public class MobilePushTests
{
    sealed class Env(string root) : IWebHostEnvironment
    {
        public string WebRootPath { get; set; } = root;
        public IFileProvider WebRootFileProvider { get; set; } = new NullFileProvider();
        public string ApplicationName { get; set; } = "test";
        public IFileProvider ContentRootFileProvider { get; set; } = new NullFileProvider();
        public string ContentRootPath { get; set; } = root;
        public string EnvironmentName { get; set; } = "Test";
    }

    static MobilePushService Make(Dictionary<string, string?> settings, string? root = null) =>
        new(new ConfigurationBuilder().AddInMemoryCollection(settings).Build(), new Env(root ?? Path.GetTempPath()), NullLogger<MobilePushService>.Instance);

    static string FakeAccount()
    {
        using var rsa = RSA.Create(2048);
        return JsonSerializer.Serialize(new Dictionary<string, string>
        {
            ["type"] = "service_account", ["project_id"] = "demo-project", ["client_email"] = "push@demo-project.iam.gserviceaccount.com",
            ["private_key"] = rsa.ExportPkcs8PrivateKeyPem(), ["token_uri"] = "https://oauth2.googleapis.com/token",
        });
    }

    [Fact]
    public void Off_without_credentials()
    {
        var push = Make(new() { ["Firebase:CredentialsFile"] = Path.Combine(Path.GetTempPath(), Guid.NewGuid() + ".json") });
        Assert.False(push.Configured);
    }

    [Fact]
    public void Reads_credentials_from_setting_or_file()
    {
        Assert.Equal("demo-project", Make(new() { ["Firebase:CredentialsJson"] = FakeAccount() }).ProjectId);

        var root = Directory.CreateTempSubdirectory().FullName;
        Directory.CreateDirectory(Path.Combine(root, "App_Data"));
        File.WriteAllText(Path.Combine(root, "App_Data", "firebase-service-account.json"), FakeAccount());
        Assert.Equal("demo-project", Make(new(), root).ProjectId);
    }

    [Fact]
    public void Broken_credentials_turn_push_off_instead_of_crashing()
    {
        Assert.False(Make(new() { ["Firebase:CredentialsJson"] = "{ not json" }).Configured);
        Assert.False(Make(new() { ["Firebase:CredentialsJson"] = "{\"project_id\":\"x\"}" }).Configured);
    }
}
