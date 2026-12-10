using System.Text;
using MyProject.API.Data;
using MyProject.API.Endpoints;
using MyProject.API.Services;

namespace MyProject.Tests;

public class ZatcaTests
{
    [Fact]
    public void Tlv_encodes_the_five_phase1_fields_in_order()
    {
        var b64 = Zatca.Tlv("منصة ديار", "300000000000003", new DateTime(2026, 11, 19, 10, 30, 0, DateTimeKind.Utc), 1150m, 150m);
        var bytes = Convert.FromBase64String(b64);
        var fields = new List<(int Tag, string Value)>();
        for (var i = 0; i < bytes.Length;)
        {
            int tag = bytes[i], len = bytes[i + 1];
            fields.Add((tag, Encoding.UTF8.GetString(bytes, i + 2, len)));
            i += 2 + len;
        }
        Assert.Equal([1, 2, 3, 4, 5], fields.Select(f => f.Tag));
        Assert.Equal("منصة ديار", fields[0].Value);
        Assert.Equal("300000000000003", fields[1].Value);
        Assert.Equal("2026-11-19T10:30:00Z", fields[2].Value);
        Assert.Equal("1150.00", fields[3].Value);
        Assert.Equal("150.00", fields[4].Value);
    }

    [Fact]
    public void Qr_svg_is_generated() => Assert.StartsWith("<svg", Zatca.QrSvg("test").TrimStart().Replace("<?xml version=\"1.0\" encoding=\"UTF-8\"?>", "").TrimStart());
}

public class CalendarParseTests
{
    const string Airbnb = "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nDTSTART;VALUE=DATE:20270110\r\nDTEND;VALUE=DATE:20270113\r\nSUMMARY:Reserved\r\nEND:VEVENT\r\n" +
        "BEGIN:VEVENT\r\nDTSTART:20270201T140000Z\r\nDTEND:20270203T100000Z\r\nSUMMARY:Airbnb (Not av\r\n ailable)\r\nEND:VEVENT\r\n" +
        "BEGIN:VEVENT\r\nDTSTART;VALUE=DATE:20270301\r\nSUMMARY:One day block\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n";

    [Fact]
    public void Parses_date_and_datetime_events_and_unfolds_lines()
    {
        var events = CalendarSync.Parse(Airbnb);
        Assert.Equal(3, events.Count);
        Assert.Equal((new DateOnly(2027, 1, 10), new DateOnly(2027, 1, 13)), (events[0].From, events[0].To));
        Assert.Equal((new DateOnly(2027, 2, 1), new DateOnly(2027, 2, 3)), (events[1].From, events[1].To));
        Assert.Equal("Airbnb (Not available)", events[1].Summary);
        // No DTEND: a one-night block.
        Assert.Equal(new DateOnly(2027, 3, 2), events[2].To);
    }

    [Fact]
    public void Ignores_garbage() => Assert.Empty(CalendarSync.Parse("<html>not a calendar</html>"));
}

public class PricingTests
{
    [Fact]
    public void Platform_coupon_keeps_owner_share_and_lowers_fee_and_vat()
    {
        var r = BookingPricing.Calculate(1000, 10, 15, 0, 200, CouponFunding.Platform, 10);
        Assert.Equal(800, r.DiscountedSubtotal);
        Assert.Equal(80, r.ServiceFee);
        Assert.Equal(132, r.Vat); // 15% of (800 + 80)
        Assert.Equal(1012, r.Total);
        Assert.Equal(100, r.Commission); // still on the full 1000
        Assert.Equal(900, r.OwnerNet);
    }

    [Fact]
    public void Host_coupon_reduces_commission_base()
    {
        var r = BookingPricing.Calculate(1000, 10, 15, 0, 200, CouponFunding.Host, 10);
        Assert.Equal(200, r.HostFundedDiscount);
        Assert.Equal(80, r.Commission);
        Assert.Equal(720, r.OwnerNet);
    }

    [Fact]
    public void Coupon_respects_cap_and_never_exceeds_subtotal()
    {
        Assert.Equal(300, BookingPricing.CouponDiscount(new Coupon { Kind = CouponKind.Percent, Value = 50, MaxDiscount = 300 }, 1000));
        Assert.Equal(400, BookingPricing.CouponDiscount(new Coupon { Kind = CouponKind.Fixed, Value = 999 }, 400));
    }
}

public class PhoneTests
{
    [Theory]
    [InlineData("0551234567", "966551234567")]
    [InlineData("551234567", "966551234567")]
    [InlineData("+966 55 123 4567", "966551234567")]
    [InlineData("00966551234567", "966551234567")]
    public void Normalizes_saudi_numbers(string input, string expected) => Assert.Equal(expected, Phones.Intl(input));
}

public class SeasonTests
{
    [Fact]
    public void Saudi_today_is_utc_plus_three()
    {
        var diff = Saudi.Now - DateTime.UtcNow;
        Assert.InRange(diff.TotalHours, 2.99, 3.01);
    }
}

public class TemplateTextTests
{
    static readonly Property Place = new() { Title = "شقة السكينة", CheckInTime = "16:00", CheckOutTime = "11:00", WifiName = "Deiyar", WifiPassword = "pass1", Rooms = 2, SingleBeds = 1, DoubleBeds = 2, Bathrooms = 1 };

    [Fact]
    public void Fills_guest_booking_and_listing_details()
    {
        var b = new Booking { Code = "BK1", CheckIn = new DateOnly(2027, 1, 18), CheckOut = new DateOnly(2027, 1, 20), Guests = 3, Total = 782.5m };
        var (text, missing) = TemplateText.Render("أهلًا {guest_first} في {property}: {nights} ليالي، {guests} ضيوف، {wifi_name}/{wifi_password}، {beds} أسرّة، {code}",
            b, Place, new User { FullName = "سلطان الغامدي" }, new User { FullName = "عبدالله الشمري" });
        Assert.Empty(missing);
        Assert.Equal("أهلًا سلطان في شقة السكينة: 2 ليالي، 3 ضيوف، Deiyar/pass1، 3 أسرّة، BK1", text);
    }

    [Fact]
    public void Reports_missing_listing_details_and_keeps_old_placeholders_working()
    {
        var (text, missing) = TemplateText.Render("{guest} — {door_code} — {المكان}", null, Place, new User { FullName = "لمى" }, null);
        Assert.Equal(["door_code"], missing);
        Assert.Equal("لمى — {door_code} — شقة السكينة", text);
        Assert.Contains("door_code", TemplateText.MissingFor(Place));
        Assert.DoesNotContain("wifi_name", TemplateText.MissingFor(Place));
    }
}
