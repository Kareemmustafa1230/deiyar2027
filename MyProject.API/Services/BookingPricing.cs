using Microsoft.EntityFrameworkCore;
using MyProject.API.Data;

namespace MyProject.API.Services;

public record PriceBreakdown(
    decimal ListSubtotal, decimal Discount, decimal HostFundedDiscount, decimal DiscountedSubtotal, decimal ServiceFee, decimal Vat, decimal Deposit, decimal Total,
    decimal CommissionPercent, decimal CommissionBase, decimal Commission, decimal OwnerNet);

/// <summary>
/// The one place booking money is calculated. Rules:
/// the guest pays (stay price − coupon) + service fee + VAT on both + refundable deposit;
/// commission is a percentage of the stay price before VAT, service fee and gateway fees;
/// a platform-funded coupon does not reduce the owner's share, a host-funded coupon reduces the commission base.
/// </summary>
public static class BookingPricing
{
    public static decimal Money(decimal value) => Math.Round(value, 2, MidpointRounding.AwayFromZero);

    public static PriceBreakdown Calculate(decimal listSubtotal, decimal serviceFeePercent, decimal vatPercent, decimal deposit, decimal discount, CouponFunding? funding, decimal commissionPercent)
    {
        var applied = Money(Math.Clamp(discount, 0, listSubtotal));
        var hostFunded = funding == CouponFunding.Host ? applied : 0;
        var discounted = listSubtotal - applied;
        var fee = Money(discounted * serviceFeePercent / 100m);
        var vat = Money((discounted + fee) * vatPercent / 100m);
        var commissionBase = listSubtotal - hostFunded;
        var commission = Money(commissionBase * commissionPercent / 100m);
        return new(listSubtotal, applied, hostFunded, discounted, fee, vat, deposit, discounted + fee + vat + deposit, commissionPercent, commissionBase, commission, commissionBase - commission);
    }

    /// <summary>A property's own rate wins, then the owner's agreed rate, then the platform default.</summary>
    public static decimal ResolveCommission(decimal? propertyPercent, decimal? ownerPercent, decimal platformPercent) => propertyPercent ?? ownerPercent ?? platformPercent;

    public static decimal CouponDiscount(Coupon c, decimal subtotal)
    {
        var raw = c.Kind == CouponKind.Percent ? subtotal * c.Value / 100m : c.Value;
        if (c.MaxDiscount is { } cap) raw = Math.Min(raw, cap);
        return Money(Math.Min(raw, subtotal));
    }
}

public class CouponService(AppDb db)
{
    public static string Normalize(string? code) => (code ?? "").Trim().ToUpperInvariant();

    /// <summary>The usable coupon and its discount, or the reason it cannot be used.</summary>
    public async Task<(Coupon? Coupon, decimal Discount, string? Error)> Evaluate(string? code, Guid? userId, Guid propertyId, decimal subtotal)
    {
        var normalized = Normalize(code);
        if (normalized.Length == 0) return (null, 0, null);
        var c = await db.Coupons.AsNoTracking().FirstOrDefaultAsync(x => x.Code == normalized);
        var now = DateTime.UtcNow;
        if (c == null || !c.IsActive) return (null, 0, "coupon_invalid");
        if ((c.StartsAt is { } s && s > now) || (c.EndsAt is { } e && e < now)) return (null, 0, "coupon_expired");
        if (c.PropertyId is { } pid && pid != propertyId) return (null, 0, "coupon_not_applicable");
        if (c.UserId is { } owner && owner != userId) return (null, 0, "coupon_not_applicable");
        if (subtotal < c.MinSubtotal) return (null, 0, "coupon_min_subtotal");
        if (c.MaxUses is { } max && c.UsedCount >= max) return (null, 0, "coupon_used_up");
        if (userId is { } uid && await db.CouponRedemptions.CountAsync(r => r.CouponId == c.Id && r.UserId == uid) >= c.MaxUsesPerUser) return (null, 0, "coupon_already_used");
        return (c, BookingPricing.CouponDiscount(c, subtotal), null);
    }

    /// <summary>Claims one use atomically, so a limited coupon can never be over-redeemed by simultaneous bookings.</summary>
    public async Task<bool> Reserve(Coupon c, Guid userId, Guid bookingId, decimal amount)
    {
        var claimed = await db.Coupons.Where(x => x.Id == c.Id && (x.MaxUses == null || x.UsedCount < x.MaxUses))
            .ExecuteUpdateAsync(s => s.SetProperty(x => x.UsedCount, x => x.UsedCount + 1));
        if (claimed == 0) return false;
        db.CouponRedemptions.Add(new CouponRedemption { CouponId = c.Id, UserId = userId, BookingId = bookingId, Amount = amount });
        return true;
    }

    /// <summary>Gives the use back when a booking was never paid.</summary>
    public async Task Release(Guid bookingId)
    {
        var redemption = await db.CouponRedemptions.FirstOrDefaultAsync(r => r.BookingId == bookingId);
        if (redemption == null) return;
        db.CouponRedemptions.Remove(redemption);
        await db.Coupons.Where(x => x.Id == redemption.CouponId && x.UsedCount > 0).ExecuteUpdateAsync(s => s.SetProperty(x => x.UsedCount, x => x.UsedCount - 1));
    }
}
