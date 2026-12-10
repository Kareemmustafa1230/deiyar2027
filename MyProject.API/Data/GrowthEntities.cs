namespace MyProject.API.Data;

// Stored as integers: only append new values.
/// <summary>When a quick reply is sent by itself. CheckInDay/CheckOutDay use OffsetDays and SendTime; Manual is never sent automatically.</summary>
public enum TemplateTrigger { BookingConfirmed, DayBeforeCheckIn, CheckInDay, CheckOutDay, AfterCheckOut, Manual }

/// <summary>One login-code send, kept for rate limiting (per phone and per IP).</summary>
public class OtpSend
{
    public long Id { get; set; }
    public string Phone { get; set; } = "";
    public string? Ip { get; set; }
    public DateTime At { get; set; } = DateTime.UtcNow;
}

/// <summary>A successful sign-in, used to spot several accounts on one device or network.</summary>
public class LoginEvent
{
    public long Id { get; set; }
    public Guid UserId { get; set; }
    public User? User { get; set; }
    public string? Ip { get; set; }
    public string? DeviceId { get; set; }
    public string? UserAgent { get; set; }
    public DateTime At { get; set; } = DateTime.UtcNow;
}

/// <summary>A browser that agreed to receive push notifications.</summary>
/// <summary>A phone running the Deiyar app, for Firebase push notifications. One row per FCM token.</summary>
public class DeviceToken
{
    public int Id { get; set; }
    public Guid UserId { get; set; }
    public string Token { get; set; } = "";
    /// <summary>ios / android</summary>
    public string Platform { get; set; } = "";
    /// <summary>guest / host: which app registered it.</summary>
    public string App { get; set; } = "guest";
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime LastSeenAt { get; set; } = DateTime.UtcNow;
}

public class PushSubscription
{
    public int Id { get; set; }
    public Guid UserId { get; set; }
    public string Endpoint { get; set; } = "";
    public string P256dh { get; set; } = "";
    public string Auth { get; set; } = "";
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>An outside calendar (Airbnb, Booking.com, Gathern...) whose busy dates are imported as blocks.</summary>
public class CalendarFeed
{
    public int Id { get; set; }
    public Guid PropertyId { get; set; }
    public string Name { get; set; } = "";
    public string Url { get; set; } = "";
    public DateTime? LastSyncedAt { get; set; }
    public string? LastError { get; set; }
    public int BlockedNights { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>A busy period read from a <see cref="CalendarFeed"/>; replaced on every sync.</summary>
public class ExternalBlock
{
    public long Id { get; set; }
    public int FeedId { get; set; }
    public Guid PropertyId { get; set; }
    public DateOnly From { get; set; }
    /// <summary>Exclusive, like a check-out date.</summary>
    public DateOnly To { get; set; }
    public string? Summary { get; set; }
}

public class SavedSearch
{
    public int Id { get; set; }
    public Guid UserId { get; set; }
    public string Name { get; set; } = "";
    /// <summary>The search page's query string (city, type, filters).</summary>
    public string Query { get; set; } = "";
    public DateTime LastCheckedAt { get; set; } = DateTime.UtcNow;
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>Automatic host → guest chat message for a booking moment (welcome, arrival instructions, check-out reminder).</summary>
public class MessageTemplate
{
    public int Id { get; set; }
    public Guid HostId { get; set; }
    /// <summary>Legacy single listing. Null: all of the host's listings.</summary>
    public Guid? PropertyId { get; set; }
    /// <summary>Listings this reply is used for; empty means all of the host's listings.</summary>
    public List<Guid> PropertyIds { get; set; } = [];
    public string Name { get; set; } = "";
    public TemplateTrigger Trigger { get; set; } = TemplateTrigger.Manual;
    /// <summary>Days relative to check-in/check-out (negative = before) for CheckInDay/CheckOutDay.</summary>
    public int OffsetDays { get; set; }
    /// <summary>"HH:mm" Saudi time for CheckInDay/CheckOutDay; null = the listing's check-in/check-out time.</summary>
    public string? SendTime { get; set; }
    /// <summary>Text with {placeholders}; see TemplateText for the list.</summary>
    public string Body { get; set; } = "";
    public bool IsActive { get; set; } = true;
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
}

public class MessageTemplateSent
{
    public int TemplateId { get; set; }
    public Guid BookingId { get; set; }
    public DateTime At { get; set; } = DateTime.UtcNow;
}

public class SearchLog
{
    public long Id { get; set; }
    public Guid? UserId { get; set; }
    public string? Text { get; set; }
    public int? CityId { get; set; }
    public int? TypeId { get; set; }
    public string Query { get; set; } = "";
    public int Results { get; set; }
    public DateTime At { get; set; } = DateTime.UtcNow;
}

/// <summary>Editable site page (about, terms, privacy, guarantee...).</summary>
public class ContentPage
{
    public string Key { get; set; } = "";
    public string TitleAr { get; set; } = "";
    public string TitleEn { get; set; } = "";
    public string BodyAr { get; set; } = "";
    public string BodyEn { get; set; } = "";
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
}

public class FaqItem
{
    public int Id { get; set; }
    public string QuestionAr { get; set; } = "";
    public string QuestionEn { get; set; } = "";
    public string AnswerAr { get; set; } = "";
    public string AnswerEn { get; set; } = "";
    /// <summary>guest | host | provider</summary>
    public string Audience { get; set; } = "guest";
    public int Order { get; set; }
}
