using Microsoft.EntityFrameworkCore;
using MyProject.API.Data;

namespace MyProject.API.Services;

/// <summary>Shared rules for two-way reviews: the guest reviews the stay, the host rates the guest.</summary>
public static class Reviews
{
    /// <summary>Either side may change what they wrote for this many days after first posting it.</summary>
    public const int EditDays = 14;

    public static DateTime EditableUntil(DateTime createdAt) => createdAt.AddDays(EditDays);
    public static bool CanEdit(DateTime createdAt) => DateTime.UtcNow <= EditableUntil(createdAt);

    /// <summary>Recomputes a listing's rating and review count from its visible reviews.</summary>
    public static async Task Recalculate(AppDb db, Guid propertyId)
    {
        var prop = await db.Properties.FindAsync(propertyId);
        if (prop == null) return;
        var visible = db.Reviews.Where(r => r.PropertyId == propertyId && !r.IsHidden);
        prop.ReviewsCount = await visible.CountAsync();
        prop.Rating = Math.Round(await visible.AverageAsync(r => (double?)r.Overall) ?? 0, 1);
        await db.SaveChangesAsync();
    }
}
