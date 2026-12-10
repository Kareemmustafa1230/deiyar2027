using Microsoft.EntityFrameworkCore;
using MyProject.API.Data;

namespace MyProject.API.Services;

public static class HostBookings
{
    /// <summary>
    /// For the given guests, the id of each one's first non-cancelled booking with this host (by booking time).
    /// A booking in the result is that guest's first stay with the host, which the host page marks as a new guest.
    /// </summary>
    public static async Task<HashSet<Guid>> FirstStays(AppDb db, Guid hostId, IEnumerable<Guid> guestIds)
    {
        var ids = guestIds.Distinct().ToList();
        if (ids.Count == 0) return [];
        var rows = await db.Bookings
            .Where(b => b.Property!.HostId == hostId && ids.Contains(b.GuestId) && b.Status != BookingStatus.Cancelled)
            .Select(b => new { b.Id, b.GuestId, b.CreatedAt })
            .ToListAsync();
        return rows.GroupBy(b => b.GuestId).Select(g => g.OrderBy(b => b.CreatedAt).ThenBy(b => b.Id).First().Id).ToHashSet();
    }
}
