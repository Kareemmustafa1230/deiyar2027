using Microsoft.EntityFrameworkCore;

namespace MyProject.API.Endpoints;

/// <summary>
/// Optional paging for list endpoints used by the mobile app. Without ?page the whole list comes back as before
/// (the website relies on that); with ?page the response is that page and the X-Total-Count header holds the full count.
/// </summary>
public static class Paging
{
    const int DefaultSize = 20;
    const int MaxSize = 100;

    public static async Task<IQueryable<T>> Page<T>(this IQueryable<T> query, HttpContext http, int? page, int? pageSize)
    {
        if (page is not { } p) return query;
        var size = Math.Clamp(pageSize ?? DefaultSize, 1, MaxSize);
        http.Response.Headers["X-Total-Count"] = (await query.CountAsync()).ToString();
        return query.Skip((Math.Max(p, 1) - 1) * size).Take(size);
    }

    /// <summary>Same as <see cref="Page{T}(IQueryable{T}, HttpContext, int?, int?)"/> for a list already in memory.</summary>
    public static IEnumerable<T> PageList<T>(this IEnumerable<T> items, HttpContext http, int? page, int? pageSize)
    {
        if (page is not { } p) return items;
        var list = items as IList<T> ?? items.ToList();
        var size = Math.Clamp(pageSize ?? DefaultSize, 1, MaxSize);
        http.Response.Headers["X-Total-Count"] = list.Count.ToString();
        return list.Skip((Math.Max(p, 1) - 1) * size).Take(size);
    }
}
