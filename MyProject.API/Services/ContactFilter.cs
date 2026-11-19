using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;

namespace MyProject.API.Services;

/// <summary>
/// Keeps guest/host chat on the platform: rejects phone numbers (in any digit style, with any separators, spelled out, or split
/// across messages), links, e-mail addresses, social handles and embedded images. Runs on the server for every message.
/// </summary>
public static partial class ContactFilter
{
    static readonly Dictionary<string, string> DigitWords = new(StringComparer.OrdinalIgnoreCase)
    {
        ["صفر"] = "0", ["زيرو"] = "0", ["واحد"] = "1", ["اثنين"] = "2", ["اثنان"] = "2", ["إثنين"] = "2", ["ثلاثة"] = "3", ["ثلاثه"] = "3", ["ثلاث"] = "3",
        ["اربعة"] = "4", ["أربعة"] = "4", ["اربعه"] = "4", ["اربع"] = "4", ["خمسة"] = "5", ["خمسه"] = "5", ["خمس"] = "5", ["ستة"] = "6", ["سته"] = "6", ["ست"] = "6",
        ["سبعة"] = "7", ["سبعه"] = "7", ["سبع"] = "7", ["ثمانية"] = "8", ["ثمانيه"] = "8", ["ثمان"] = "8", ["تسعة"] = "9", ["تسعه"] = "9", ["تسع"] = "9",
        ["عشرين"] = "20", ["ثلاثين"] = "30", ["اربعين"] = "40", ["أربعين"] = "40", ["خمسين"] = "50", ["ستين"] = "60", ["سبعين"] = "70", ["ثمانين"] = "80", ["تسعين"] = "90",
        ["zero"] = "0", ["one"] = "1", ["two"] = "2", ["three"] = "3", ["four"] = "4", ["five"] = "5", ["six"] = "6", ["seven"] = "7", ["eight"] = "8", ["nine"] = "9",
    };

    /// <summary>Platform reference codes (bookings, units, claims, transfers) are allowed even though they are long numbers.</summary>
    [GeneratedRegex(@"\b(BK|DY|CL|TR)\d{4,}\b", RegexOptions.IgnoreCase)] private static partial Regex PlatformCode();
    [GeneratedRegex(@"(?<![\d/\-.])(?:(?:0?[1-9]|[12]\d|3[01])[/\-.](?:0?[1-9]|1[0-2])[/\-.](?:20|14)\d{2}|(?:20|14)\d{2}[/\-.](?:0?[1-9]|1[0-2])[/\-.](?:0?[1-9]|[12]\d|3[01]))(?![\d/\-.])")] private static partial Regex CalendarDate();
    [GeneratedRegex(@"(?<![\d:])(?:[01]?\d|2[0-3]):[0-5]\d(?![\d:])")] private static partial Regex ClockTime();
    /// <summary>The letters O and l typed in place of 0 and 1 next to a digit.</summary>
    [GeneratedRegex(@"(?<![a-zA-Z])[oO](?=\d)|(?<=\d)[oO](?![a-zA-Z])")] private static partial Regex LetterZero();
    [GeneratedRegex(@"(?<![a-zA-Z])[lI](?=\d)|(?<=\d)[lI](?![a-zA-Z])")] private static partial Regex LetterOne();
    /// <summary>Up to three letters glued between digits, as in 05a55b66.</summary>
    [GeneratedRegex(@"(?<=\d)\p{L}{1,3}(?=\d)")] private static partial Regex LetterGap();
    /// <summary>Digits joined only by symbols, spaces or emoji; letters end the run.</summary>
    [GeneratedRegex(@"\d+(?:[^\d\p{L}]+\d+)*")] private static partial Regex NumberRun();
    [GeneratedRegex(@"\d+")] private static partial Regex DigitGroup();
    [GeneratedRegex(@"^(?:00966|966|0)?5\d{8}$")] private static partial Regex SaudiMobile();
    /// <summary>The opening of a Saudi mobile number, used to stop a split number before its last pieces are sent.</summary>
    [GeneratedRegex(@"^(?:00966|966|0)5\d{4,}$")] private static partial Regex SaudiMobileStart();
    [GeneratedRegex(@"(رقمي|جوالي|موبايلي|جوال|موبايل|كلمني|كلّمني|اتصل|واتس|my number|call me|whats\s*app)", RegexOptions.IgnoreCase)] private static partial Regex ContactIntent();
    [GeneratedRegex(@"(https?:|ftp:|data:|www\.|wa\.me|t\.me|bit\.ly|goo\.gl|<img|!\[)", RegexOptions.IgnoreCase)] private static partial Regex Url();
    [GeneratedRegex(@"\b[a-z0-9\-]{2,}\s*(\.|\(dot\)|\[dot\]|dot|دوت)\s*(com|net|org|sa|me|io|ly|co|app|link|info|biz|xyz|online|store|site|gl|ws)\b", RegexOptions.IgnoreCase)] private static partial Regex Domain();
    [GeneratedRegex(@"[a-z0-9._%+\-]+\s*(@|\(at\)|\[at\])\s*[a-z0-9.\-]+\s*\.\s*[a-z]{2,}", RegexOptions.IgnoreCase)] private static partial Regex Email();
    [GeneratedRegex(@"(^|\s)@[a-z0-9_.]{3,}", RegexOptions.IgnoreCase)] private static partial Regex Handle();
    [GeneratedRegex(@"(واتس|واتساب|whats\s*app|سناب|snap\s*chat|انستا|instagram|تلجرام|telegram|تيليجرام)\s*[:：]?\s*\S{4,}", RegexOptions.IgnoreCase)] private static partial Regex SocialWithId();

    /// <summary>Turns every digit style into 0-9 (Arabic, fullwidth, circled, keycap emoji) and drops invisible characters and diacritics.</summary>
    static string Normalize(string text)
    {
        var sb = new StringBuilder(text.Length);
        foreach (var rune in text.EnumerateRunes())
        {
            var category = Rune.GetUnicodeCategory(rune);
            if (category is UnicodeCategory.Format or UnicodeCategory.NonSpacingMark or UnicodeCategory.EnclosingMark) continue;
            var value = category is UnicodeCategory.DecimalDigitNumber or UnicodeCategory.OtherNumber ? Rune.GetNumericValue(rune) : -1;
            if (value is >= 0 and <= 9 && value == Math.Floor(value)) sb.Append((char)('0' + (int)value));
            else sb.Append(rune.ToString());
        }
        return sb.ToString();
    }

    static string? DigitsOfToken(string token)
    {
        if (token.Length > 0 && token.All(char.IsAsciiDigit)) return token;
        if (DigitWords.TryGetValue(token, out var d)) return d;
        return token.StartsWith('و') && token.Length > 2 && DigitWords.TryGetValue(token[1..], out var d2) ? d2 : null;
    }

    /// <summary>Digit words become digits only beside another number, so "شخص واحد" and "ثلاث ليالي" stay ordinary words.</summary>
    static string SpellOut(string s)
    {
        var tokens = Regex.Split(s, @"[\s،,\-\.]+").Where(w => w.Length > 0).ToArray();
        var digits = tokens.Select(DigitsOfToken).ToArray();
        var allDigits = digits.All(d => d != null);
        for (var i = 0; i < tokens.Length; i++)
            if (digits[i] != null && (allDigits || (i > 0 && digits[i - 1] != null) || (i + 1 < tokens.Length && digits[i + 1] != null)))
                tokens[i] = digits[i]!;
        return string.Join(' ', tokens);
    }

    /// <summary>The text with normal dates, times and platform codes removed, leaving only numbers that could be contact details.</summary>
    static string NumbersOnlyView(string normalized)
    {
        var s = PlatformCode().Replace(normalized, " ");
        s = CalendarDate().Replace(s, " ");
        s = ClockTime().Replace(s, " ");
        s = LetterOne().Replace(LetterZero().Replace(s, "0"), "1");
        return LetterGap().Replace(SpellOut(s), "");
    }

    /// <summary>Lists of prices such as "1500 - 2000" are common in chat and are not phone numbers.</summary>
    static bool AllRoundPrices(IReadOnlyCollection<string> groups) =>
        groups.Count > 0 && groups.All(g => g.Length is >= 3 and <= 5 && g[0] != '0' && (g.EndsWith("00") || g.EndsWith("50")));

    static bool LooksLikePhone(IReadOnlyList<string> groups)
    {
        var total = groups.Sum(g => g.Length);
        if (total < 8 || AllRoundPrices(groups.ToList())) return false;
        return total >= 9 || groups.Count != 2;
    }

    static bool HasPhone(string normalized)
    {
        // Seven or more number words or short numbers in a row ("صفر خمسة خمسة ...").
        var run = 0;
        foreach (var w in Regex.Split(normalized, @"[\s،,\-\.]+").Where(w => w.Length > 0))
        {
            var d = DigitsOfToken(w);
            if (d is { Length: <= 3 }) { if (++run >= 7) return true; }
            else run = 0;
        }
        var s = NumbersOnlyView(normalized);
        foreach (Match m in NumberRun().Matches(s))
            if (LooksLikePhone(DigitGroup().Matches(m.Value).Select(g => g.Value).ToList())) return true;
        var all = string.Concat(DigitGroup().Matches(s).Select(g => g.Value));
        return SaudiMobile().IsMatch(all) || (all.Length >= 5 && ContactIntent().IsMatch(s));
    }

    /// <summary>null when the message is allowed, otherwise "phone", "link", "email" or "social".</summary>
    public static string? Check(string text)
    {
        var s = Normalize(text);
        var withoutCodes = PlatformCode().Replace(s, " ");
        if (Email().IsMatch(withoutCodes)) return "email";
        if (Url().IsMatch(withoutCodes) || Domain().IsMatch(withoutCodes)) return "link";
        if (HasPhone(s)) return "phone";
        if (SocialWithId().IsMatch(withoutCodes) || Handle().IsMatch(withoutCodes)) return "social";
        return null;
    }

    /// <summary>A sent message reduced to the digits it contributes toward a split number.</summary>
    public record Fragment(long MessageId, string Digits, bool NumberOnly, DateTime At);

    /// <summary>The number piece in a message, or null for a normal sentence that merely mentions a number.</summary>
    public static Fragment? FragmentOf(long messageId, string text, DateTime at)
    {
        var s = NumbersOnlyView(Normalize(text));
        var digits = string.Concat(DigitGroup().Matches(s).Select(g => g.Value));
        var letters = s.Count(char.IsLetter);
        return digits.Length == 0 || letters > MaxFragmentLetters ? null : new Fragment(messageId, digits, letters == 0, at);
    }

    const int MaxFragmentLetters = 18;
    static readonly TimeSpan LooseNumberWindow = TimeSpan.FromMinutes(30);

    /// <summary>
    /// Finds a phone number spread over the sender's latest messages (oldest first, the new message last).
    /// Returns the ids of the messages that form it, or null.
    /// </summary>
    public static IReadOnlyList<long>? FindSplitNumber(IReadOnlyList<Fragment> fragments)
    {
        if (fragments.Count < 2) return null;
        return Scan(fragments, numberOnly: false) ?? (fragments[^1].NumberOnly ? Scan(fragments.Where(f => f.NumberOnly).ToList(), numberOnly: true) : null);
    }

    static IReadOnlyList<long>? Scan(IReadOnlyList<Fragment> pool, bool numberOnly)
    {
        var digits = "";
        var used = new List<Fragment>();
        for (var i = pool.Count - 1; i >= 0 && digits.Length < 16; i--)
        {
            digits = pool[i].Digits + digits;
            used.Add(pool[i]);
            if (used.Count < 2) continue;
            if (SaudiMobile().IsMatch(digits)) return used.Select(f => f.MessageId).ToList();
            if (!numberOnly) continue;
            var recent = pool[^1].At - pool[i].At <= LooseNumberWindow;
            if (SaudiMobileStart().IsMatch(digits) || (recent && digits.Length >= 9 && !AllRoundPrices(used.Select(f => f.Digits).ToList())))
                return used.Select(f => f.MessageId).ToList();
        }
        return null;
    }

    /// <summary>A copy for the moderation log that never stores the number itself.</summary>
    public static string MaskedSample(string text)
    {
        var masked = DigitGroup().Replace(Normalize(text), m => new string('•', m.Length));
        return masked.Length <= 160 ? masked : masked[..160];
    }
}
