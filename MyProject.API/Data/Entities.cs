using NetTopologySuite.Geometries;

namespace MyProject.API.Data;

public enum UserRole { Guest, Host, Provider, Admin }
public enum Direction { North, South, East, West, NorthEast, NorthWest, SouthEast, SouthWest }
public enum PropertyStatus { Pending, Approved, Rejected, Hidden }
public enum BookingStatus { PendingPayment, Confirmed, CheckedIn, Completed, Cancelled }
public enum PaymentMethod { Card, BankTransfer, Tamara, Tabby, ApplePay }
public enum ServiceBookingStatus { Pending, Accepted, Rejected, Arrived, Done, Confirmed, Cancelled }
// Stored as integers: only append new values so existing rows keep their meaning.
public enum TicketStatus { Open, Answered, Closed, InProgress, Resolved }

/// <summary>Admin-managed option lists used by search filters and the add-property wizard.</summary>
public enum LookupKind { Category, Classification, Amenity, Kitchen, PoolType, BathType, Policy, Capacity, ServiceCategory }

/// <summary>Stored as integers: only append new values.</summary>
public enum PayoutSchedule { AfterCheckout, Threshold, Weekly }

public class User
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public string FullName { get; set; } = "";
    public string Phone { get; set; } = "";
    public string? Email { get; set; }
    /// <summary>Google account ("sub") linked for one-tap sign-in.</summary>
    public string? GoogleId { get; set; }
    /// <summary>Apple account ("sub") linked for Sign in with Apple.</summary>
    public string? AppleId { get; set; }
    public UserRole Role { get; set; } = UserRole.Guest;
    public string? AvatarUrl { get; set; }
    public string? Address { get; set; }
    public DateOnly? BirthDate { get; set; }
    public string? Bio { get; set; }
    public bool IsActive { get; set; } = true;
    public bool ProfileCompleted { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public VerificationStatus VerificationStatus { get; set; } = VerificationStatus.Unverified;
    public string? DisabledReason { get; set; }
    /// <summary>Soft delete: personal data is wiped but bookings and the financial history stay intact.</summary>
    public DateTime? DeletedAt { get; set; }
    /// <summary>Temporary chat suspension after repeated attempts to share contact details.</summary>
    public DateTime? ChatMutedUntil { get; set; }
    /// <summary>Chat stays off until an admin reviews the account.</summary>
    public bool ChatRestricted { get; set; }
    /// <summary>Commission agreed with this owner; overrides the platform default unless the property has its own.</summary>
    public decimal? CommissionPercent { get; set; }
    public string? PayoutBankName { get; set; }
    public string? PayoutAccountName { get; set; }
    public string? PayoutIban { get; set; }
    /// <summary>When the owner wants their balance sent: after each stay (default), once it reaches PayoutThreshold, or weekly.</summary>
    public PayoutSchedule PayoutSchedule { get; set; }
    /// <summary>Last time the payout bank account was added or changed; recent changes are flagged to finance before paying.</summary>
    public DateTime? PayoutBankUpdatedAt { get; set; }
    public decimal? PayoutThreshold { get; set; }
    /// <summary>Admins only: comma-separated admin sections this staff member may open. Null = full access (super admin).</summary>
    public string? StaffPermissions { get; set; }
    /// <summary>Shared to invite friends; each side gets a coupon (see ReferralService).</summary>
    public string? ReferralCode { get; set; }
    public Guid? ReferredById { get; set; }
    public bool ReferralRewarded { get; set; }
}

public class OtpCode
{
    public int Id { get; set; }
    public string Phone { get; set; } = "";
    public string Code { get; set; } = "";
    public DateTime ExpiresAt { get; set; }
    public int Attempts { get; set; }
}

public class City
{
    public int Id { get; set; }
    public string NameAr { get; set; } = "";
    public string NameEn { get; set; } = "";
    public string? ImageUrl { get; set; }
    /// <summary>Photographer and license, shown on the photo when its license requires credit.</summary>
    public string? ImageCredit { get; set; }
    public string? ImageCreditUrl { get; set; }
    public List<District> Districts { get; set; } = [];
}

public class District
{
    public int Id { get; set; }
    public int CityId { get; set; }
    public string NameAr { get; set; } = "";
    public string NameEn { get; set; } = "";
}

public class PropertyType
{
    public int Id { get; set; }
    public string NameAr { get; set; } = "";
    public string NameEn { get; set; } = "";
    public string Icon { get; set; } = "home";
}

public class Lookup
{
    public int Id { get; set; }
    public LookupKind Kind { get; set; }
    public string NameAr { get; set; } = "";
    public string NameEn { get; set; } = "";
    public string? Icon { get; set; }
    // Capacity buckets use Min/Max, other kinds ignore them.
    public int? Min { get; set; }
    public int? Max { get; set; }
}

public class Property
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public string Code { get; set; } = "";
    public Guid HostId { get; set; }
    public User? Host { get; set; }
    public string Title { get; set; } = "";
    public string Description { get; set; } = "";
    public int CityId { get; set; }
    public City? City { get; set; }
    public int DistrictId { get; set; }
    public District? District { get; set; }
    public string Address { get; set; } = "";
    public Point Location { get; set; } = new(46.67, 24.71) { SRID = 4326 };
    public double Lat { get; set; }
    public double Lng { get; set; }
    public int TypeId { get; set; }
    public PropertyType? Type { get; set; }
    public Direction Direction { get; set; }
    public int Area { get; set; }
    public int Rooms { get; set; }
    public int MasterRooms { get; set; }
    public int SingleBeds { get; set; }
    public int DoubleBeds { get; set; }
    public int Bathrooms { get; set; }
    public int Pools { get; set; }
    public int Capacity { get; set; }
    public decimal PricePerNight { get; set; }
    public int DiscountPercent { get; set; }
    public decimal? Deposit { get; set; }
    public bool FreeCancellation { get; set; }
    public string CancellationPolicy { get; set; } = "";
    public string CheckInTime { get; set; } = "16:00";
    public string CheckOutTime { get; set; } = "12:00";
    public string? VideoUrl { get; set; }
    public PropertyStatus Status { get; set; } = PropertyStatus.Pending;
    public bool IsFeatured { get; set; }
    public bool LocationGuaranteed { get; set; }
    public double Rating { get; set; }
    public int ReviewsCount { get; set; }
    public int Views { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public string? PermitNumber { get; set; }
    public int? CancellationPolicyId { get; set; }
    public CancellationPolicy? CancellationPolicyRef { get; set; }
    public string? ReviewReason { get; set; }
    public DateTime? SubmittedAt { get; set; }
    /// <summary>True only when the owner hid the listing themselves; an admin-hidden listing can only come back through admin review.</summary>
    public bool HiddenByHost { get; set; }
    public DateTime? ReviewedAt { get; set; }
    public Guid? ReviewedById { get; set; }
    /// <summary>Ministry of Tourism licence for short-term rental units (required by law in KSA).</summary>
    public string? TourismLicense { get; set; }
    public DateOnly? TourismLicenseExpiry { get; set; }
    /// <summary>Arrival guide: shown to the guest only on a confirmed booking, from the day of check-in.</summary>
    public string? AccessCode { get; set; }
    public string? WifiName { get; set; }
    public string? WifiPassword { get; set; }
    public string? ArrivalGuide { get; set; }
    /// <summary>How the guest gets in: SmartLock, Keypad, KeyBox, Reception or HostMeets (null = not set).</summary>
    public string? CheckInMethod { get; set; }
    /// <summary>What to do when leaving (keys, rubbish, AC…), shown with the arrival guide.</summary>
    public string? CheckOutGuide { get; set; }
    /// <summary>Unit access, shown to the guest with the arrival guide: floor (0 = ground), unit number and photos
    /// (building, entrance, door; outer + inner door when HasInnerDoor) so the guest finds the place without calling.</summary>
    public int? AccessFloor { get; set; }
    public string? AccessUnitNumber { get; set; }
    public string? AccessBuildingPhoto { get; set; }
    public string? AccessEntrancePhoto { get; set; }
    public string? AccessDoorPhoto { get; set; }
    public bool AccessHasInnerDoor { get; set; }
    public string? AccessInnerDoorPhoto { get; set; }
    /// <summary>Secret part of the public .ics export link.</summary>
    public string IcalToken { get; set; } = Guid.NewGuid().ToString("N");
    /// <summary>Provider service booked automatically for each check-out (cleaning).</summary>
    public Guid? AutoCleaningServiceId { get; set; }
    public List<PropertyDocument> Documents { get; set; } = [];
    public List<PropertyImage> Images { get; set; } = [];
    public List<Lookup> Lookups { get; set; } = [];

    public decimal EffectivePrice => Math.Round(PricePerNight * (100 - DiscountPercent) / 100m, 2);
}

public class PropertyImage
{
    public int Id { get; set; }
    public Guid PropertyId { get; set; }
    public string Url { get; set; } = "";
    public int Order { get; set; }
    /// <summary>Which part of the place it shows (living, bedroom, kitchen…), for the guest photo tour. Null = not sorted.</summary>
    public string? Room { get; set; }

    public static readonly string[] Rooms = ["living", "bedroom", "kitchen", "dining", "bathroom", "outdoor", "pool", "entrance", "view", "other"];
}

public class Booking
{
    public Guid Id { get; set; } = Guid.NewGuid();
    /// <summary>The owner payout that settled this booking's earnings.</summary>
    public Guid? PayoutTransferId { get; set; }
    public string Code { get; set; } = "";
    public Guid PropertyId { get; set; }
    public Property? Property { get; set; }
    public Guid GuestId { get; set; }
    public User? Guest { get; set; }
    public DateOnly CheckIn { get; set; }
    public DateOnly CheckOut { get; set; }
    public int Guests { get; set; } = 1;
    public decimal NightPrice { get; set; }
    public decimal Subtotal { get; set; }
    public decimal ServiceFee { get; set; }
    public decimal Vat { get; set; }
    public decimal Deposit { get; set; }
    public decimal ExtraFees { get; set; }
    public decimal Total { get; set; }
    public decimal Refund { get; set; }
    /// <summary>Platform commission taken from the host's share (hostCommissionPercent at booking time).</summary>
    public decimal HostCommission { get; set; }
    public PaymentMethod PaymentMethod { get; set; }
    public BookingStatus Status { get; set; } = BookingStatus.Confirmed;
    public string? Notes { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public int? CancellationPolicyId { get; set; }
    public CancelledBy? CancelledBy { get; set; }
    public Guid? CancelledById { get; set; }
    public string? CancellationReason { get; set; }
    public DateTime? CancelledAt { get; set; }
    public decimal CancellationPenalty { get; set; }
    public decimal CancellationCompensation { get; set; }
    /// <summary>Human-readable record of the rule that produced the refund, kept even if the policy changes later.</summary>
    public string? CancellationRuleApplied { get; set; }
    public bool DepositReleased { get; set; }
    /// <summary>Coupon discount off the stay price. <see cref="HostFundedDiscount"/> is the part the owner carries.</summary>
    public decimal Discount { get; set; }
    public decimal HostFundedDiscount { get; set; }
    public string? CouponCode { get; set; }
    /// <summary>The commission rate in force when the booking was made; later rate changes never rewrite it.</summary>
    public decimal CommissionPercent { get; set; }
    public decimal GatewayFee { get; set; }
    /// <summary>Unpaid bookings keep their dates only until this moment.</summary>
    public DateTime? HoldExpiresAt { get; set; }
    public DateTime? ConfirmedAt { get; set; }

    public int Nights => CheckOut.DayNumber - CheckIn.DayNumber;
    /// <summary>What the stay earns the owner before any gateway fee they carry.</summary>
    public decimal HostShare => Subtotal - HostFundedDiscount - HostCommission;
}

public class Review
{
    public int Id { get; set; }
    public Guid BookingId { get; set; }
    public Guid PropertyId { get; set; }
    public Guid GuestId { get; set; }
    public User? Guest { get; set; }
    public int Overall { get; set; }
    public int Accuracy { get; set; }
    public int Cleanliness { get; set; }
    public int Facilities { get; set; }
    public int HostScore { get; set; }
    public string Comment { get; set; } = "";
    public List<string> Photos { get; set; } = [];
    public string? HostReply { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    /// <summary>Set when the guest edits the review (allowed for Reviews.EditDays after posting).</summary>
    public DateTime? UpdatedAt { get; set; }
    public bool IsHidden { get; set; }
    public string? ModerationReason { get; set; }
    public Guid? ModeratedById { get; set; }
    public DateTime? ModeratedAt { get; set; }
}

public class Favorite
{
    public Guid UserId { get; set; }
    public Guid PropertyId { get; set; }
    public Property? Property { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public class PropertyView
{
    public long Id { get; set; }
    public Guid UserId { get; set; }
    public Guid PropertyId { get; set; }
    public DateTime At { get; set; } = DateTime.UtcNow;
}

public class Notification
{
    public long Id { get; set; }
    public Guid UserId { get; set; }
    public string Title { get; set; } = "";
    public string Body { get; set; } = "";
    public string Type { get; set; } = "info";
    public string? Link { get; set; }
    /// <summary>What it is about, shown as a second line (e.g. the unit's name).</summary>
    public string? Subject { get; set; }
    public bool IsRead { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>Hero slides and featured offers on the home page, managed from the admin panel.</summary>
public class Offer
{
    public int Id { get; set; }
    public string Kind { get; set; } = "offer"; // hero | offer
    public string Title { get; set; } = "";
    public string Subtitle { get; set; } = "";
    public string ImageUrl { get; set; } = "";
    public string? Badge { get; set; }
    public string? Link { get; set; }
    public bool IsActive { get; set; } = true;
    public int Order { get; set; }
}

public class Service
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid ProviderId { get; set; }
    public User? Provider { get; set; }
    public int CategoryId { get; set; }
    public Lookup? Category { get; set; }
    public string Title { get; set; } = "";
    public string Description { get; set; } = "";
    public decimal Price { get; set; }
    public int DurationMinutes { get; set; } = 60;
    public string? ImageUrl { get; set; }
    public bool IsActive { get; set; } = true;
    public double Rating { get; set; }
    public int ReviewsCount { get; set; }
}

public class ServiceBooking
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid ServiceId { get; set; }
    public Service? Service { get; set; }
    public Guid HostId { get; set; }
    public User? Host { get; set; }
    public Guid PropertyId { get; set; }
    public Property? Property { get; set; }
    public DateTime ScheduledAt { get; set; }
    public decimal Price { get; set; }
    public string? Notes { get; set; }
    public string? ProviderNote { get; set; }
    public ServiceBookingStatus Status { get; set; } = ServiceBookingStatus.Pending;
    public int? Rating { get; set; }
    public string? Comment { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public class SupportTicket
{
    public int Id { get; set; }
    public Guid UserId { get; set; }
    public User? User { get; set; }
    public string Subject { get; set; } = "";
    public string Message { get; set; } = "";
    public string? Reply { get; set; }
    public TicketStatus Status { get; set; } = TicketStatus.Open;
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public TicketCategory Category { get; set; } = TicketCategory.Other;
    public TicketPriority Priority { get; set; } = TicketPriority.Normal;
    public Guid? AssignedToId { get; set; }
    public User? AssignedTo { get; set; }
    public Guid? BookingId { get; set; }
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
    public List<TicketMessage> Messages { get; set; } = [];
}

/// <summary>A conversation the user moved to "past conversations". It comes back to the inbox when a message newer than <see cref="ArchivedAt"/> arrives.</summary>
public class ConversationArchive
{
    public Guid UserId { get; set; }
    public Guid OtherUserId { get; set; }
    /// <summary>Time of the conversation's last message when it was archived.</summary>
    public DateTime ArchivedAt { get; set; }
}

public class Message
{
    public long Id { get; set; }
    public Guid SenderId { get; set; }
    public User? Sender { get; set; }
    public Guid ReceiverId { get; set; }
    public User? Receiver { get; set; }
    public Guid? PropertyId { get; set; }
    public string Body { get; set; } = "";
    public bool IsRead { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    /// <summary>Set when this message turned out to be part of a split phone number; its text is no longer shown to anyone.</summary>
    public DateTime? MaskedAt { get; set; }
}

/// <summary>A blocked attempt to share contact details in chat, with the penalty it triggered.</summary>
public class ChatViolation
{
    public long Id { get; set; }
    public Guid UserId { get; set; }
    public User? User { get; set; }
    public Guid ReceiverId { get; set; }
    public string Kind { get; set; } = "phone";
    public bool Split { get; set; }
    public string Action { get; set; } = "warning";
    /// <summary>The message with every digit hidden, so the log never stores the number itself.</summary>
    public string? Sample { get; set; }
    /// <summary>Cleared by an admin: no longer counts toward the penalty ladder.</summary>
    public bool Cleared { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>Key/value platform settings (fees, filter ranges, texts) editable by admins.</summary>
public class Setting
{
    public string Key { get; set; } = "";
    public string Value { get; set; } = "";
}
