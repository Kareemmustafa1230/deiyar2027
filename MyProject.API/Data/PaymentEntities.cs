namespace MyProject.API.Data;

// Enums here are stored as integers: only append new values so existing rows keep their meaning.
public enum PaymentStatus { Initiated, Paid, Failed, Cancelled, Expired, PartiallyRefunded, Refunded, NeedsReview }
public enum PaymentPurpose { Booking, Extension, DateChange }
public enum RefundStatus { Pending, Processing, Succeeded, Failed, Manual }
public enum CouponKind { Percent, Fixed }
public enum CouponFunding { Platform, Host }

/// <summary>One attempt to collect money from a guest into the platform's merchant account.</summary>
public class Payment
{
    public Guid Id { get; set; } = Guid.NewGuid();
    /// <summary>Our own unique reference, shared with the gateway and shown on the guest's return page.</summary>
    public string Reference { get; set; } = "";
    public Guid BookingId { get; set; }
    public Booking? Booking { get; set; }
    public Guid GuestId { get; set; }
    public PaymentPurpose Purpose { get; set; }
    public PaymentMethod Method { get; set; }
    public string Provider { get; set; } = "";
    public decimal Amount { get; set; }
    public string Currency { get; set; } = "SAR";
    public decimal GatewayFee { get; set; }
    public decimal RefundedAmount { get; set; }
    public PaymentStatus Status { get; set; } = PaymentStatus.Initiated;
    public string? ProviderInvoiceId { get; set; }
    public string? ProviderPaymentId { get; set; }
    public string? CheckoutUrl { get; set; }
    public string? FailureReason { get; set; }
    /// <summary>New stay dates, applied only after a date change or extension is paid.</summary>
    public DateOnly? NewCheckIn { get; set; }
    public DateOnly? NewCheckOut { get; set; }
    public DateTime ExpiresAt { get; set; }
    public DateTime? PaidAt { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>Remembers each gateway event so a repeated webhook is never processed twice.</summary>
public class PaymentWebhookEvent
{
    public long Id { get; set; }
    public string Provider { get; set; } = "";
    public string EventId { get; set; } = "";
    public string Type { get; set; } = "";
    public string? ProviderInvoiceId { get; set; }
    public bool Processed { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>Money returned to a guest through the gateway, or handed to finance when the gateway cannot do it.</summary>
public class PaymentRefund
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public string Reference { get; set; } = "";
    public Guid PaymentId { get; set; }
    public Payment? Payment { get; set; }
    public Guid BookingId { get; set; }
    public decimal Amount { get; set; }
    public RefundStatus Status { get; set; } = RefundStatus.Pending;
    public string Reason { get; set; } = "";
    public string? ProviderReference { get; set; }
    public string? FailureReason { get; set; }
    public Guid? CreatedById { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
}

public class Coupon
{
    public int Id { get; set; }
    public string Code { get; set; } = "";
    public CouponKind Kind { get; set; }
    public decimal Value { get; set; }
    public decimal? MaxDiscount { get; set; }
    public decimal MinSubtotal { get; set; }
    /// <summary>Platform: the owner still earns on the full price. Host: the owner's earnings and commission use the discounted price.</summary>
    public CouponFunding FundedBy { get; set; }
    public Guid? PropertyId { get; set; }
    public DateTime? StartsAt { get; set; }
    public DateTime? EndsAt { get; set; }
    public int? MaxUses { get; set; }
    public int MaxUsesPerUser { get; set; } = 1;
    public int UsedCount { get; set; }
    public bool IsActive { get; set; } = true;
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public class CouponRedemption
{
    public long Id { get; set; }
    public int CouponId { get; set; }
    public Guid UserId { get; set; }
    public Guid BookingId { get; set; }
    public decimal Amount { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}
