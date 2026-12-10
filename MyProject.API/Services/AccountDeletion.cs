using Microsoft.EntityFrameworkCore;
using MyProject.API.Data;

namespace MyProject.API.Services;

/// <summary>
/// Deletes an account (by an admin, or by the user from the app). Soft delete: personal data, identity documents,
/// sign-in links and devices are wiped; bookings and ledger rows stay for the financial history.
/// </summary>
public static class AccountDeletion
{
    /// <summary>Returns null when deleted, otherwise the reason it can't be deleted yet.</summary>
    public static async Task<string?> Delete(User u, string reason, AppDb db, PrivateFiles files, LedgerService ledger, AuditService audit)
    {
        var id = u.Id;
        var today = DateOnly.FromDateTime(DateTime.UtcNow);
        if (await db.Bookings.AnyAsync(b => (b.GuestId == id || b.Property!.HostId == id) && b.Status != BookingStatus.Cancelled && b.Status != BookingStatus.Completed && b.CheckOut >= today))
            return "has_active_bookings";
        if (await db.Claims.AnyAsync(c => (c.ClaimantId == id || c.RespondentId == id) && c.Status == ClaimStatus.UnderReview))
            return "has_open_claims";
        if (await ledger.Balance(id) != 0) return "has_balance";

        var docIds = (await db.Verifications.Where(v => v.UserId == id).ToListAsync()).SelectMany(v => v.FileIds).ToList();
        await files.Delete(docIds);
        foreach (var v in await db.Verifications.Where(v => v.UserId == id).ToListAsync()) { v.DocumentNumber = "deleted"; v.FileIds = []; }
        audit.Log("user.delete", "user", id, $"حذف الحساب ({u.FullName}): {reason}");
        u.FullName = "حساب محذوف"; u.Phone = $"deleted-{u.Id:N}"; u.Email = null; u.AvatarUrl = null; u.Address = null; u.Bio = null; u.BirthDate = null;
        u.GoogleId = null; u.AppleId = null;
        u.IsActive = false; u.DeletedAt = DateTime.UtcNow; u.DisabledReason = reason;
        await db.Properties.Where(x => x.HostId == id && (x.Status == PropertyStatus.Approved || x.Status == PropertyStatus.Hidden))
            .ExecuteUpdateAsync(s => s.SetProperty(x => x.Status, PropertyStatus.Hidden).SetProperty(x => x.HiddenByHost, false));
        await db.DeviceTokens.Where(d => d.UserId == id).ExecuteDeleteAsync();
        await db.PushSubscriptions.Where(s => s.UserId == id).ExecuteDeleteAsync();
        await db.Favorites.Where(f => f.UserId == id).ExecuteDeleteAsync();
        await db.SavedSearches.Where(s => s.UserId == id).ExecuteDeleteAsync();
        await db.SaveChangesAsync();
        return null;
    }
}
