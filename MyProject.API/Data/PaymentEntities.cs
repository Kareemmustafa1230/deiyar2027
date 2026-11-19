namespace MyProject.API.Data;

// Enums here are stored as integers: only append new values so existing rows keep their meaning.
public enum PaymentStatus { Pending, Paid, Failed, Expired, Refunded, Cancelled, PartiallyRefunded }
public enum CouponKind { Percent, Fixed }
public enum CouponFunding { Platform, Host }

/// <summary>One attempt to collect a booking's total, through a gateway (Moyasar, Tamara, Tabby), a bank transfer, or the demo stand-in.</summary>
public class Payment
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid BookingId { get; set; }
    public Booking? Booking { get; set; }
    public Guid GuestId { get; set; }
    public PaymentMethod Method { get; set; }
    /// <summary>moyasar | tamara | tabby | bank | demo</summary>
    public string Provider { get; set; } = "";
    public decimal Amount { get; set; }
    public string Currency { get; set; } = "SAR";
    public PaymentStatus Status { get; set; } = PaymentStatus.Pending;
    /// <summary>The gateway's id for the checkout (Moyasar invoice, Tamara order, Tabby payment).</summary>
    public string? ProviderReference { get; set; }
    public string? ProviderPaymentId { get; set; }
    public string? RedirectUrl { get; set; }
    /// <summary>Bank transfers: the reference the guest typed after sending the money.</summary>
    public string? TransferReference { get; set; }
    public decimal RefundedAmount { get; set; }
    public string? RefundError { get; set; }
    public string? FailureReason { get; set; }
    public Guid? ReviewedById { get; set; }
    public DateTime ExpiresAt { get; set; }
    public DateTime? PaidAt { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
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
    /// <summary>Personal coupon (referral / welcome): only this account can use it.</summary>
    public Guid? UserId { get; set; }
    public string? Note { get; set; }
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
