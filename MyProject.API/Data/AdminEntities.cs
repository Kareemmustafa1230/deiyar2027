namespace MyProject.API.Data;

// Enums here are stored as integers: only append new values so existing rows keep their meaning.
public enum VerificationStatus { Unverified, Pending, Verified, Rejected }
public enum IdDocumentType { NationalId, Iqama, Passport, GccId }
public enum ReviewDecision { Pending, Approved, Rejected }
public enum TicketCategory { Booking, Payment, Property, Account, Compensation, Technical, Other }
public enum TicketPriority { Low, Normal, High, Urgent }
public enum CancelledBy { Guest, Host, Platform }
public enum PropertyDocumentKind { Permit, Ownership, Other }
public enum ClaimantRole { Host, Guest }
/// <summary>NeedsInfo: the admin asked the claimant for more; their reply puts it back under review.</summary>
public enum ClaimStatus { UnderReview, Approved, PartiallyApproved, Rejected, NeedsInfo }
public enum EvidencePhase { Before, After, Document }
public enum TransferKind { HostPayout, GuestRefund, Compensation }
public enum TransferStatus { Pending, Processing, Paid, Failed, Cancelled, Approved, Rejected }

/// <summary>
/// Ledger entry kinds. <see cref="Ledger.Sign"/> says how each one moves the balance the platform owes the party (UserId).
/// Informational kinds (money in, platform revenue, VAT) do not touch any party balance.
/// </summary>
public enum LedgerKind
{
    GuestPayment, PlatformFee, HostCommission, Vat, HostEarning, DepositHeld,
    GuestRefund, HostEarningReversal, HostPenalty, GuestCompensation, HostCompensation, DamageCharge, DepositRefund, TransferOut,
    PlatformPenaltyIncome,
    GatewayFee, HostGatewayFee, PlatformDiscount, GatewayRefundOut,
}

public static class Ledger
{
    /// <summary>+1 increases what the platform owes the party, -1 decreases it, 0 = informational.</summary>
    public static int Sign(LedgerKind k) => k switch
    {
        LedgerKind.HostEarning or LedgerKind.GuestRefund or LedgerKind.GuestCompensation or LedgerKind.HostCompensation or LedgerKind.DepositRefund => 1,
        LedgerKind.HostEarningReversal or LedgerKind.HostPenalty or LedgerKind.DamageCharge or LedgerKind.TransferOut or LedgerKind.HostGatewayFee or LedgerKind.GatewayRefundOut => -1,
        _ => 0,
    };
}

/// <summary>Private upload (ID documents, permits, claim evidence). Served only through signed, short-lived links.</summary>
public class StoredFile
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid OwnerId { get; set; }
    public string FileName { get; set; } = "";
    public string ContentType { get; set; } = "";
    public long Size { get; set; }
    public string StoragePath { get; set; } = "";
    public string Purpose { get; set; } = "";
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public class AuditLog
{
    public long Id { get; set; }
    public Guid? ActorId { get; set; }
    public string ActorName { get; set; } = "";
    public string Action { get; set; } = "";
    public string EntityType { get; set; } = "";
    public string EntityId { get; set; } = "";
    public string? Summary { get; set; }
    public string? Data { get; set; }
    public string? Ip { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public class TicketMessage
{
    public long Id { get; set; }
    public int TicketId { get; set; }
    public Guid SenderId { get; set; }
    public User? Sender { get; set; }
    public bool IsStaff { get; set; }
    /// <summary>Staff-only note, never shown to the requester.</summary>
    public bool IsInternal { get; set; }
    public string Body { get; set; } = "";
    public List<Guid> FileIds { get; set; } = [];
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public class IdentityVerification
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid UserId { get; set; }
    public User? User { get; set; }
    public IdDocumentType DocumentType { get; set; }
    public string DocumentNumber { get; set; } = "";
    public string FullNameOnDocument { get; set; } = "";
    public DateOnly? BirthDate { get; set; }
    public DateOnly? ExpiryDate { get; set; }
    public string? Nationality { get; set; }
    public List<Guid> FileIds { get; set; } = [];
    public ReviewDecision Status { get; set; } = ReviewDecision.Pending;
    public string? Reason { get; set; }
    public Guid? ReviewedById { get; set; }
    public DateTime? ReviewedAt { get; set; }
    public DateTime SubmittedAt { get; set; } = DateTime.UtcNow;
}

public class PropertyDocument
{
    public int Id { get; set; }
    public Guid PropertyId { get; set; }
    public PropertyDocumentKind Kind { get; set; }
    public Guid FileId { get; set; }
    public string? Note { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>Admin-defined cancellation policy. Every percentage comes from the admin; nothing is hard-coded.</summary>
public class CancellationPolicy
{
    public int Id { get; set; }
    public string NameAr { get; set; } = "";
    public string NameEn { get; set; } = "";
    public string Description { get; set; } = "";
    public bool IsActive { get; set; } = true;
    public bool IsDefault { get; set; }
    /// <summary>When true the guest service fee is refunded with the same percentage as the stay amount.</summary>
    public bool RefundServiceFee { get; set; }
    /// <summary>Rules count hours before this Saudi hour on the check-in date (e.g. 12 = noon) instead of the unit's check-in time.</summary>
    public int? DeadlineHour { get; set; }
    /// <summary>False for a strict policy: the guest can neither cancel nor change dates.</summary>
    public bool GuestCanCancel { get; set; } = true;
    /// <summary>Shown to hosts when choosing: 1 recommended, -1 not recommended, 0 neutral.</summary>
    public int Recommendation { get; set; }
    public int SortOrder { get; set; }
    public List<CancellationRule> Rules { get; set; } = [];
}

/// <summary>
/// Applies when the booking is cancelled by <see cref="CancelledBy"/> at least <see cref="MinHoursBeforeCheckIn"/> hours before check-in
/// (the rule with the largest matching threshold wins). Percentages are of the stay amount (subtotal).
/// </summary>
public class CancellationRule
{
    public int Id { get; set; }
    public int PolicyId { get; set; }
    public CancelledBy CancelledBy { get; set; }
    public int MinHoursBeforeCheckIn { get; set; }
    public decimal RefundPercent { get; set; }
    /// <summary>Charged to the party who cancelled (host only; a guest's penalty is simply the part not refunded).</summary>
    public decimal PenaltyPercent { get; set; }
    /// <summary>Paid to the other party.</summary>
    public decimal CompensationPercent { get; set; }
}

public class CompensationClaim
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public string Code { get; set; } = "";
    public Guid BookingId { get; set; }
    public Booking? Booking { get; set; }
    public Guid ClaimantId { get; set; }
    public User? Claimant { get; set; }
    public ClaimantRole ClaimantRole { get; set; }
    public Guid RespondentId { get; set; }
    public User? Respondent { get; set; }
    public string Reason { get; set; } = "";
    public string Description { get; set; } = "";
    public decimal AmountRequested { get; set; }
    public decimal? AmountApproved { get; set; }
    public ClaimStatus Status { get; set; } = ClaimStatus.UnderReview;
    /// <summary>When the stay ended (check-out date + the unit's check-out time, Saudi time) — the 48h window starts here.</summary>
    public DateTime BookingEndAt { get; set; }
    public DateTime? DeadlineAt { get; set; }
    public DateTime SubmittedAt { get; set; } = DateTime.UtcNow;
    public string? DecisionReason { get; set; }
    public Guid? DecidedById { get; set; }
    public DateTime? DecidedAt { get; set; }
    public List<ClaimItem> Items { get; set; } = [];
    public List<ClaimEvidence> Evidence { get; set; } = [];
}

public class ClaimItem
{
    public int Id { get; set; }
    public Guid ClaimId { get; set; }
    public string Title { get; set; } = "";
    public string? Description { get; set; }
    public decimal Amount { get; set; }
}

/// <summary>The follow-up conversation on a claim between the claimant, the other party and the platform.</summary>
public class ClaimMessage
{
    public int Id { get; set; }
    public Guid ClaimId { get; set; }
    public Guid SenderId { get; set; }
    public User? Sender { get; set; }
    /// <summary>Admin, Claimant or Respondent.</summary>
    public string SenderRole { get; set; } = "";
    public string Body { get; set; } = "";
    public List<Guid> FileIds { get; set; } = [];
    /// <summary>Set on an admin message that asked the claimant for more information.</summary>
    public bool RequestsInfo { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public class ClaimEvidence
{
    public int Id { get; set; }
    public Guid ClaimId { get; set; }
    public int? ItemId { get; set; }
    public EvidencePhase Phase { get; set; }
    public Guid FileId { get; set; }
    public string? Caption { get; set; }
}

public class LedgerEntry
{
    public long Id { get; set; }
    public LedgerKind Kind { get; set; }
    public Guid? UserId { get; set; }
    public User? User { get; set; }
    public Guid? BookingId { get; set; }
    public Booking? Booking { get; set; }
    public Guid? ClaimId { get; set; }
    public Guid? TransferId { get; set; }
    /// <summary>Always positive; the direction comes from <see cref="Ledger.Sign"/>.</summary>
    public decimal Amount { get; set; }
    public string Description { get; set; } = "";
    public Guid? CreatedById { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    /// <summary>Unique, human-traceable id of this entry.</summary>
    public string Reference { get; set; } = "LG" + Guid.NewGuid().ToString("N")[..18].ToUpperInvariant();
    /// <summary>Stops the same financial event being posted twice.</summary>
    public string? IdempotencyKey { get; set; }
    public Guid? PaymentId { get; set; }
    public string? GatewayReference { get; set; }
    public string Status { get; set; } = "Posted";
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>Money sent out by the platform (bank transfer done by the finance team, then recorded here with its reference).</summary>
public class Transfer
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public string Code { get; set; } = "";
    public Guid RecipientId { get; set; }
    public User? Recipient { get; set; }
    public TransferKind Kind { get; set; }
    public decimal Amount { get; set; }
    public TransferStatus Status { get; set; } = TransferStatus.Pending;
    public string? Reference { get; set; }
    public string? Note { get; set; }
    public Guid? BookingId { get; set; }
    public Guid? ClaimId { get; set; }
    public Guid? CreatedById { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime? PaidAt { get; set; }
    public Guid? RequestedById { get; set; }
    public Guid? ApprovedById { get; set; }
    public DateTime? ApprovedAt { get; set; }
    public string? RejectionReason { get; set; }
    public Guid? ProofFileId { get; set; }
    /// <summary>The owner's bank account at the moment the payout was created, so history stays correct if they change it later.</summary>
    public string? PayoutBankName { get; set; }
    public string? PayoutAccountName { get; set; }
    public string? PayoutIban { get; set; }
    /// <summary>The bank details the owner had on file when asking, kept even if they change them later.</summary>
    public string? BankDetails { get; set; }
    public string? IdempotencyKey { get; set; }
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;

    public static readonly TransferStatus[] Open = [TransferStatus.Pending, TransferStatus.Approved, TransferStatus.Processing];
}

/// <summary>Host's rating of a guest after the stay.</summary>
public class GuestRating
{
    public int Id { get; set; }
    public Guid BookingId { get; set; }
    public Guid HostId { get; set; }
    public User? Host { get; set; }
    public Guid GuestId { get; set; }
    public User? Guest { get; set; }
    public int Score { get; set; }
    public string Comment { get; set; } = "";
    /// <summary>Set when the host edits the rating (allowed for Reviews.EditDays after posting).</summary>
    public DateTime? UpdatedAt { get; set; }
    public bool IsHidden { get; set; }
    public string? ModerationReason { get; set; }
    public Guid? ModeratedById { get; set; }
    public DateTime? ModeratedAt { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>Host's calendar override for one night: a custom price and/or the night closed to bookings.</summary>
public class PropertyDay
{
    public Guid PropertyId { get; set; }
    public DateOnly Date { get; set; }
    /// <summary>Overrides the base nightly price (the listing discount is not applied on top of it).</summary>
    public decimal? Price { get; set; }
    public bool Blocked { get; set; }
}

/// <summary>Named high/low season: every night From..To (inclusive) costs Price unless a single night has its own calendar price.</summary>
public class PropertySeason
{
    public int Id { get; set; }
    public Guid PropertyId { get; set; }
    public string Name { get; set; } = "";
    public DateOnly From { get; set; }
    public DateOnly To { get; set; }
    public decimal Price { get; set; }
    /// <summary>Optional: only these weekdays (0 = Sunday) inside the season, e.g. weekends.</summary>
    public List<int> Weekdays { get; set; } = [];
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>
/// Recurring automatic discount: every day from StartTime (Saudi time) until EndTime (or midnight), nights starting today
/// up to DaysAhead days later get Percent off. Rules add up as the day goes on (10% at 06:00 + 10% at 12:00 = 20%) and the total
/// starts again from zero the next day. The host sets it once; it applies by itself each day.
/// </summary>
public class PropertyDiscountRule
{
    public int Id { get; set; }
    public Guid PropertyId { get; set; }
    public string Name { get; set; } = "";
    public decimal Percent { get; set; }
    public string StartTime { get; set; } = "18:00";
    public string? EndTime { get; set; }
    public int DaysAhead { get; set; }
    public List<int> Weekdays { get; set; } = [];
    public bool IsActive { get; set; } = true;
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>Standing price for one weekday (0 = Sunday), used every week unless a season or a single night says otherwise.</summary>
public class PropertyWeekdayPrice
{
    public Guid PropertyId { get; set; }
    public int Weekday { get; set; }
    public decimal Price { get; set; }
}
