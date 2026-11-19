using System.Net;
using System.Text;
using Microsoft.EntityFrameworkCore;
using MyProject.API.Data;

namespace MyProject.API.Endpoints;

/// <summary>Search engines and link previews: sitemap, robots.txt, and per-listing meta tags injected into the SPA's index.html.</summary>
public static class SeoEndpoints
{
    static string Site(HttpContext http) => $"{http.Request.Scheme}://{http.Request.Host}";

    public static void MapSeo(this WebApplication app)
    {
        app.MapGet("/robots.txt", (HttpContext http) =>
            Results.Text($"User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /host\nDisallow: /provider\nDisallow: /api/\nSitemap: {Site(http)}/sitemap.xml\n", "text/plain"));

        app.MapGet("/sitemap.xml", async (HttpContext http, AppDb db) =>
        {
            var site = Site(http);
            var sb = new StringBuilder("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<urlset xmlns=\"http://www.sitemaps.org/schemas/sitemap/0.9\">\n");
            void Url(string path, DateTime? mod = null, string freq = "weekly") =>
                sb.Append($"  <url><loc>{site}{path}</loc>{(mod is { } m ? $"<lastmod>{m:yyyy-MM-dd}</lastmod>" : "")}<changefreq>{freq}</changefreq></url>\n");
            Url("/", null, "daily"); Url("/search", null, "daily"); Url("/host-with-us");
            foreach (var k in new[] { "about", "terms", "privacy", "faq" }) Url($"/{k}", null, "monthly");
            foreach (var c in await db.Cities.Select(c => c.Id).ToListAsync()) Url($"/search?cityId={c}", null, "daily");
            foreach (var p in await db.Properties.Where(p => p.Status == PropertyStatus.Approved).Select(p => new { p.Id, p.CreatedAt }).ToListAsync()) Url($"/property/{p.Id}", p.CreatedAt);
            sb.Append("</urlset>\n");
            return Results.Text(sb.ToString(), "application/xml");
        });
    }

    /// <summary>Serves index.html with the listing's title, description and first photo so WhatsApp/X/Google show a rich preview.</summary>
    public static async Task<IResult> PropertyPage(Guid id, HttpContext http, AppDb db, IWebHostEnvironment env)
    {
        var file = Path.Combine(env.WebRootPath ?? Path.Combine(env.ContentRootPath, "wwwroot"), "index.html");
        if (!File.Exists(file)) return Results.NotFound();
        var html = await File.ReadAllTextAsync(file);
        var p = await db.Properties.Where(x => x.Id == id && x.Status == PropertyStatus.Approved)
            .Select(x => new { x.Title, x.Description, x.PricePerNight, City = x.City!.NameAr, Image = x.Images.OrderBy(i => i.Order).Select(i => i.Url).FirstOrDefault(), x.Rating, x.ReviewsCount })
            .FirstOrDefaultAsync();
        if (p != null)
        {
            var site = Site(http);
            var image = p.Image is { } img ? (img.StartsWith("http") ? img : site + img) : $"{site}/favicon.svg";
            var desc = $"{p.City} · {p.PricePerNight:0} ر.س / الليلة · {(p.Description.Length > 140 ? p.Description[..140] + "…" : p.Description)}";
            string E(string s) => WebUtility.HtmlEncode(s);
            var tags = $"""
                <title>{E(p.Title)} | ديار</title>
                <meta name="description" content="{E(desc)}" />
                <link rel="canonical" href="{site}/property/{id}" />
                <meta property="og:type" content="website" /><meta property="og:site_name" content="ديار" />
                <meta property="og:title" content="{E(p.Title)}" /><meta property="og:description" content="{E(desc)}" />
                <meta property="og:image" content="{E(image)}" /><meta property="og:url" content="{site}/property/{id}" />
                <meta name="twitter:card" content="summary_large_image" />
                <script type="application/ld+json">{System.Text.Json.JsonSerializer.Serialize(new Dictionary<string, object?>
                {
                    ["@context"] = "https://schema.org", ["@type"] = "LodgingBusiness", ["name"] = p.Title, ["image"] = image, ["address"] = p.City,
                    ["priceRange"] = $"{p.PricePerNight:0} SAR",
                    ["aggregateRating"] = p.ReviewsCount > 0 ? new Dictionary<string, object> { ["@type"] = "AggregateRating", ["ratingValue"] = p.Rating, ["reviewCount"] = p.ReviewsCount, ["bestRating"] = 10 } : null,
                }).Replace("</", "<\\/")}</script>
                """;
            html = System.Text.RegularExpressions.Regex.Replace(html, "<title>.*?</title>", "", System.Text.RegularExpressions.RegexOptions.Singleline);
            html = html.Replace("</head>", tags + "\n</head>");
        }
        return Results.Content(html, "text/html; charset=utf-8");
    }
}
