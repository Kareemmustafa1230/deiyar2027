using System.Text.RegularExpressions;

namespace MyProject.API.Services;

/// <summary>Sorts written guest reviews into the subjects they mention, so guests can filter reviews by what matters to them.</summary>
public static class ReviewTopics
{
    public record Topic(string Key, string Ar, string En, string Emoji, Regex Pattern);

    static Topic Make(string key, string ar, string en, string emoji, string pattern) =>
        new(key, ar, en, emoji, new Regex(pattern, RegexOptions.IgnoreCase | RegexOptions.Compiled));

    public static readonly IReadOnlyList<Topic> All =
    [
        Make("cleanliness", "النظافة", "Cleanliness", "🧼", @"نظاف|نظيف|\bclean"),
        Make("hospitality", "حُسن الضيافة", "Hospitality", "🎁", @"مضيف|استقبال|ضياف|تعامل|متعاون|\bhost|\bwelcom"),
        Make("location", "الموقع", "Location", "📍", @"موقع|\blocation\b"),
        Make("view", "الإطلالة", "View", "🌅", @"إطلال|اطلال|\bviews?\b"),
        Make("calm", "الهدوء", "Quiet", "🌿", @"هدوء|هادي|هادئ|\bquiet|\bcalm"),
        Make("privacy", "الخصوصية", "Privacy", "🔒", @"خصوصي|\bprivacy\b|\bprivate\b"),
        Make("pool", "المسبح", "Pool", "🏊", @"مسبح|\bpool"),
        Make("family", "مناسب للعوايل", "Family friendly", "👨‍👩‍👧", @"عوايل|عائل|عايل|بزارين|أطفال|اطفال|\bfamil|\bkids?\b"),
        Make("seating", "الجلسات", "Seating areas", "🛋️", @"جلسات|جلسة|\bseating\b"),
        Make("accuracy", "مطابق للصور", "Matches the photos", "📸", @"نفس الصور|مطابق|\bas pictured\b|\bmatch"),
        Make("kitchen", "المطبخ", "Kitchen", "🍳", @"مطبخ|\bkitchen"),
        Make("value", "القيمة مقابل السعر", "Value", "💰", @"سعر|يستاهل|\bprice|\bvalue\b"),
        Make("cooling", "التكييف", "Air conditioning", "❄️", @"مكيف|تكييف|\bair\s*condition|\bAC\b"),
    ];

    public static List<string> Of(string comment) =>
        string.IsNullOrWhiteSpace(comment) ? [] : All.Where(t => t.Pattern.IsMatch(comment)).Select(t => t.Key).ToList();
}
