using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using MyProject.API.Data;

namespace MyProject.API.Services;

/// <summary>Writes the admin audit trail. Call it next to every sensitive change, before SaveChanges.</summary>
public class AuditService(AppDb db, IHttpContextAccessor http)
{
    public void Log(string action, string entityType, object entityId, string? summary = null, object? data = null)
    {
        var p = http.HttpContext?.User;
        var id = p?.FindFirstValue(ClaimTypes.NameIdentifier);
        db.AuditLogs.Add(new AuditLog
        {
            ActorId = id != null ? Guid.Parse(id) : null,
            ActorName = p?.FindFirstValue(ClaimTypes.Name) ?? "system",
            Action = action, EntityType = entityType, EntityId = entityId.ToString() ?? "", Summary = summary,
            Data = data == null ? null : JsonSerializer.Serialize(data),
            Ip = http.HttpContext?.Connection.RemoteIpAddress?.ToString(),
        });
    }
}

/// <summary>
/// Private files live outside wwwroot (App_Data/files) and are only reachable through signed links that expire.
/// Endpoints decide who may see a file and hand out links with <see cref="Link"/>.
/// </summary>
public class PrivateFiles(AppDb db, IWebHostEnvironment env, IConfiguration config)
{
    public static readonly Dictionary<string, string> Allowed = new()
    {
        [".jpg"] = "image/jpeg", [".jpeg"] = "image/jpeg", [".png"] = "image/png", [".webp"] = "image/webp", [".heic"] = "image/heic",
        [".pdf"] = "application/pdf", [".mp4"] = "video/mp4", [".mov"] = "video/quicktime", [".webm"] = "video/webm",
    };
    public const long MaxImageBytes = 15 * 1024 * 1024, MaxVideoBytes = 100 * 1024 * 1024;

    string Root => Path.Combine(env.ContentRootPath, "App_Data", "files");

    byte[] Key => SHA256.HashData(Encoding.UTF8.GetBytes("files:" + config["Jwt:Key"]));

    public async Task<(StoredFile? file, string? error)> Save(IFormFile f, Guid owner, string purpose)
    {
        var ext = Path.GetExtension(f.FileName).ToLowerInvariant();
        if (!Allowed.TryGetValue(ext, out var type)) return (null, "file_type_not_allowed");
        var max = type.StartsWith("video/") ? MaxVideoBytes : MaxImageBytes;
        if (f.Length == 0 || f.Length > max) return (null, "file_too_large");
        Directory.CreateDirectory(Root);
        var file = new StoredFile { OwnerId = owner, FileName = Path.GetFileName(f.FileName), ContentType = type, Size = f.Length, Purpose = purpose };
        file.StoragePath = $"{file.Id:N}{ext}";
        await using (var fs = File.Create(Path.Combine(Root, file.StoragePath))) await f.CopyToAsync(fs);
        db.Files.Add(file);
        return (file, null);
    }

    string Sign(Guid id, long exp) =>
        Convert.ToHexString(HMACSHA256.HashData(Key, Encoding.UTF8.GetBytes($"{id:N}.{exp}")))[..32].ToLowerInvariant();

    /// <summary>A link valid for 30 minutes. Only call it after checking the viewer may see the file.</summary>
    public string Link(Guid id)
    {
        var exp = DateTimeOffset.UtcNow.AddMinutes(30).ToUnixTimeSeconds();
        return $"/api/files/{id}?exp={exp}&sig={Sign(id, exp)}";
    }

    public bool Verify(Guid id, long exp, string sig) =>
        exp > DateTimeOffset.UtcNow.ToUnixTimeSeconds() && CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(Sign(id, exp)), Encoding.UTF8.GetBytes(sig ?? ""));

    public string PathOf(StoredFile f) => Path.Combine(Root, f.StoragePath);

    /// <summary>File views for a list of ids, with signed links.</summary>
    public async Task<List<FileView>> Views(IEnumerable<Guid> ids)
    {
        var list = ids.ToList();
        if (list.Count == 0) return [];
        var files = await db.Files.Where(f => list.Contains(f.Id)).ToListAsync();
        return files.OrderBy(f => list.IndexOf(f.Id)).Select(f => new FileView(f.Id, f.FileName, f.ContentType, f.Size, Link(f.Id))).ToList();
    }

    public async Task Delete(IEnumerable<Guid> ids)
    {
        var list = ids.ToList();
        foreach (var f in await db.Files.Where(f => list.Contains(f.Id)).ToListAsync())
        {
            try { File.Delete(PathOf(f)); } catch (IOException) { }
            db.Files.Remove(f);
        }
    }

    /// <summary>True when every id is a file uploaded by <paramref name="owner"/> (stops people attaching other users' files).</summary>
    public async Task<bool> OwnsAll(IEnumerable<Guid> ids, Guid owner)
    {
        var list = ids.Distinct().ToList();
        return list.Count == 0 || await db.Files.CountAsync(f => list.Contains(f.Id) && f.OwnerId == owner) == list.Count;
    }
}

public record FileView(Guid Id, string FileName, string ContentType, long Size, string Url);

public record CancelOutcome(decimal Refund, decimal Penalty, decimal Compensation, decimal HostEarningLost, decimal FeeRefund, decimal VatRefund, string RuleText, int? PolicyId);

/// <summary>Turns the admin-defined policy into amounts. No percentage is assumed: when no rule matches, the documented fallback applies.</summary>
public class CancellationService(AppDb db)
{
    /// <summary>Saudi time (UTC+3, no DST) is used for check-in/out moments.</summary>
    public static DateTime LocalToUtc(DateOnly date, string time)
    {
        var t = TimeOnly.TryParse(time, out var v) ? v : new TimeOnly(12, 0);
        return DateTime.SpecifyKind(date.ToDateTime(t).AddHours(-3), DateTimeKind.Utc);
    }

    public async Task<CancellationPolicy?> PolicyFor(Property p) =>
        p.CancellationPolicyId is { } id
            ? await db.CancellationPolicies.Include(x => x.Rules).FirstOrDefaultAsync(x => x.Id == id)
            : await db.CancellationPolicies.Include(x => x.Rules).FirstOrDefaultAsync(x => x.IsDefault && x.IsActive);

    public async Task<CancelOutcome> Compute(Booking b, Property p, CancelledBy by, DateTime nowUtc)
    {
        if (b.Status == BookingStatus.PendingPayment) return new(0, 0, 0, 0, 0, 0, "لم يتم دفع الحجز، لذلك لا يوجد مبلغ مسترد", null);
        var policy = await PolicyFor(p);
        var anchor = policy?.DeadlineHour is { } h ? $"{h:00}:00" : p.CheckInTime;
        var hours = (LocalToUtc(b.CheckIn, anchor) - nowUtc).TotalHours;
        var hostShare = b.HostShare;

        if (by == CancelledBy.Platform)
            return new(b.Total, 0, 0, hostShare, b.ServiceFee, b.Vat, "إلغاء من المنصة: استرداد كامل", policy?.Id);

        var rule = policy?.Rules.Where(r => r.CancelledBy == by && hours >= r.MinHoursBeforeCheckIn).OrderByDescending(r => r.MinHoursBeforeCheckIn).FirstOrDefault();
        decimal refundPct, penaltyPct = 0, compPct = 0;
        string text;
        if (rule != null)
        {
            refundPct = rule.RefundPercent; penaltyPct = rule.PenaltyPercent; compPct = rule.CompensationPercent;
            var from = policy!.DeadlineHour is { } dh ? $"من الساعة {dh}:00 يوم الدخول" : "من وقت الدخول";
            text = $"{policy.NameAr}: إلغاء {(by == CancelledBy.Guest ? "الضيف" : "المالك")} قبل {Math.Floor(hours)} ساعة {from} (قاعدة ≥ {rule.MinHoursBeforeCheckIn} ساعة) → استرداد {refundPct}%"
                 + (penaltyPct > 0 ? $"، غرامة {penaltyPct}%" : "") + (compPct > 0 ? $"، تعويض {compPct}%" : "");
        }
        else
        {
            // Fallback when the admin defined no matching rule: the party who did not cancel is never left out of pocket.
            refundPct = by == CancelledBy.Host ? 100 : 0;
            text = policy == null ? "لا توجد سياسة إلغاء محددة للوحدة: " : $"{policy.NameAr}: لا توجد قاعدة مطابقة: ";
            text += by == CancelledBy.Host ? "استرداد كامل للضيف (إلغاء المالك)" : "لا يُسترد مبلغ الإقامة (يُسترد التأمين فقط)";
        }
        refundPct = Math.Clamp(refundPct, 0, 100);
        var r = refundPct / 100m;
        var stayRefund = Math.Round(b.Subtotal * r, 2);
        var feeRefund = by == CancelledBy.Host || policy?.RefundServiceFee == true ? Math.Round(b.ServiceFee * (by == CancelledBy.Host ? 1 : r), 2) : 0;
        var taxable = b.Subtotal + b.ServiceFee;
        var vatRefund = taxable == 0 ? 0 : Math.Round(b.Vat * (stayRefund + feeRefund) / taxable, 2);
        var refund = stayRefund + feeRefund + vatRefund + b.Deposit;
        var hostLost = by == CancelledBy.Host ? hostShare : Math.Round(hostShare * r, 2);
        return new(refund, Math.Round(b.Subtotal * penaltyPct / 100m, 2), Math.Round(b.Subtotal * compPct / 100m, 2), hostLost, feeRefund, vatRefund, text, policy?.Id);
    }
}

/// <summary>Records every money movement of a booking, claim or transfer in the ledger.</summary>
public class LedgerService(AppDb db)
{
    static string Code(string prefix) => $"{prefix}{DateTime.UtcNow:yyMMdd}{Random.Shared.Next(100000, 999999)}";

    void Add(LedgerKind k, Guid? user, Booking? b, decimal amount, string desc, Guid? actor = null, Guid? claim = null, Guid? transfer = null)
    {
        if (amount == 0) return;
        db.Ledger.Add(new LedgerEntry { Kind = k, UserId = user, BookingId = b?.Id, Amount = amount, Description = desc, CreatedById = actor, ClaimId = claim, TransferId = transfer });
    }

    public void OnBookingPaid(Booking b, Guid hostId)
    {
        Add(LedgerKind.GuestPayment, b.GuestId, b, b.Total, $"دفع الحجز {b.Code}");
        Add(LedgerKind.PlatformFee, null, b, b.ServiceFee, $"رسوم خدمة {b.Code}");
        Add(LedgerKind.HostCommission, hostId, b, b.HostCommission, $"عمولة المنصة من المالك {b.Code}");
        Add(LedgerKind.Vat, null, b, b.Vat, $"ضريبة {b.Code}");
        Add(LedgerKind.HostEarning, hostId, b, b.HostShare, $"مستحق المالك عن {b.Code}");
        // A platform-funded coupon is the platform's cost: the owner still earns on the full price.
        Add(LedgerKind.PlatformFee, null, b, -(b.Discount - b.HostFundedDiscount), $"خصم كوبون {b.CouponCode} على المنصة {b.Code}");
        Add(LedgerKind.DepositHeld, b.GuestId, b, b.Deposit, $"تأمين محجوز {b.Code}");
    }

    public void OnCancelled(Booking b, Guid hostId, CancelOutcome o, Guid? actor)
    {
        Add(LedgerKind.GuestRefund, b.GuestId, b, o.Refund, $"استرداد إلغاء {b.Code}", actor);
        Add(LedgerKind.HostEarningReversal, hostId, b, o.HostEarningLost, $"عكس مستحق المالك بسبب إلغاء {b.Code}", actor);
        if (b.CancelledBy == CancelledBy.Host)
        {
            Add(LedgerKind.HostPenalty, hostId, b, o.Penalty, $"غرامة إلغاء المالك {b.Code}", actor);
            Add(LedgerKind.GuestCompensation, b.GuestId, b, o.Compensation, $"تعويض الضيف عن إلغاء المالك {b.Code}", actor);
            if (o.Penalty > o.Compensation) Add(LedgerKind.PlatformPenaltyIncome, null, b, o.Penalty - o.Compensation, $"صافي غرامة {b.Code}", actor);
        }
        // Platform revenue that went back to the guest is recorded as a negative informational entry.
        Add(LedgerKind.PlatformFee, null, b, -o.FeeRefund, $"رد رسوم الخدمة {b.Code}", actor);
        Add(LedgerKind.Vat, null, b, -o.VatRefund, $"رد الضريبة {b.Code}", actor);
        if (b.Subtotal > 0 && o.HostEarningLost > 0 && b.CancelledBy != CancelledBy.Host)
            Add(LedgerKind.HostCommission, hostId, b, -Math.Round(b.HostCommission * o.HostEarningLost / Math.Max(1, b.Subtotal - b.HostCommission), 2), $"رد العمولة {b.Code}", actor);
        if (o.Refund > 0) NewTransfer(b.GuestId, TransferKind.GuestRefund, o.Refund + (b.CancelledBy == CancelledBy.Host ? o.Compensation : 0), $"استرداد الحجز {b.Code}", b.Id, null, actor);
    }

    /// <summary>Date change or extension: records the difference so the ledger keeps matching the booking.</summary>
    public void OnAmountsChanged(Booking b, Guid hostId, decimal oldTotal, decimal oldFee, decimal oldVat, decimal oldExtra, decimal oldEarning, string what)
    {
        Add(LedgerKind.GuestPayment, b.GuestId, b, b.Total - oldTotal, $"{what} {b.Code}");
        Add(LedgerKind.PlatformFee, null, b, (b.ServiceFee + b.ExtraFees) - (oldFee + oldExtra), $"{what} {b.Code}");
        Add(LedgerKind.Vat, null, b, b.Vat - oldVat, $"{what} {b.Code}");
        var earning = b.HostShare;
        if (earning > oldEarning) Add(LedgerKind.HostEarning, hostId, b, earning - oldEarning, $"{what} {b.Code}");
        else Add(LedgerKind.HostEarningReversal, hostId, b, oldEarning - earning, $"{what} {b.Code}");
    }

    public void OnDepositReleased(Booking b, Guid? actor)
    {
        Add(LedgerKind.DepositRefund, b.GuestId, b, b.Deposit, $"إفراج عن تأمين {b.Code}", actor);
    }

    public void OnClaimApproved(CompensationClaim c, decimal amount, Guid? actor)
    {
        if (c.ClaimantRole == ClaimantRole.Host)
        {
            Add(LedgerKind.HostCompensation, c.ClaimantId, c.Booking, amount, $"تعويض أضرار {c.Code}", actor, c.Id);
            Add(LedgerKind.DamageCharge, c.RespondentId, c.Booking, amount, $"خصم تعويض أضرار {c.Code}", actor, c.Id);
        }
        else
        {
            Add(LedgerKind.GuestCompensation, c.ClaimantId, c.Booking, amount, $"تعويض الضيف {c.Code}", actor, c.Id);
            Add(LedgerKind.HostPenalty, c.RespondentId, c.Booking, amount, $"خصم تعويض لصالح الضيف {c.Code}", actor, c.Id);
        }
    }

    public Transfer NewTransfer(Guid recipient, TransferKind kind, decimal amount, string note, Guid? booking, Guid? claim, Guid? actor)
    {
        var t = new Transfer { Code = Code("TR"), RecipientId = recipient, Kind = kind, Amount = amount, Note = note, BookingId = booking, ClaimId = claim, CreatedById = actor };
        db.Transfers.Add(t);
        return t;
    }

    public void OnTransferPaid(Transfer t, Guid? actor) =>
        Add(LedgerKind.TransferOut, t.RecipientId, null, t.Amount, $"تحويل {t.Code}" + (t.Reference is { Length: > 0 } r ? $" (مرجع {r})" : ""), actor, t.ClaimId, t.Id);

    /// <summary>What the platform owes a user right now (positive) or what the user owes (negative).</summary>
    public async Task<decimal> Balance(Guid user)
    {
        var rows = await db.Ledger.Where(l => l.UserId == user).GroupBy(l => l.Kind).Select(g => new { g.Key, sum = g.Sum(x => x.Amount) }).ToListAsync();
        return rows.Sum(r => Ledger.Sign(r.Key) * r.sum);
    }

    /// <summary>Gives bookings made before the ledger existed their entries, so totals cover the whole history.</summary>
    public async Task Backfill()
    {
        var missing = await db.Bookings.Include(b => b.Property).Where(b => !db.Ledger.Any(l => l.BookingId == b.Id)).ToListAsync();
        foreach (var b in missing)
        {
            OnBookingPaid(b, b.Property!.HostId);
            if (b.Status == BookingStatus.Cancelled)
            {
                Add(LedgerKind.GuestRefund, b.GuestId, b, b.Refund, $"استرداد إلغاء {b.Code} (سجل سابق)");
                Add(LedgerKind.HostEarningReversal, b.Property.HostId, b, b.Subtotal - b.HostCommission, $"عكس مستحق المالك {b.Code} (سجل سابق)");
            }
        }
        if (missing.Count > 0) await db.SaveChangesAsync();
    }
}

public static class Paging
{
    public static async Task<object> Page<T>(this IQueryable<T> q, int? page, int? size)
    {
        var s = Math.Clamp(size ?? 20, 1, 100);
        var p = Math.Max(1, page ?? 1);
        var total = await q.CountAsync();
        return new { items = await q.Skip((p - 1) * s).Take(s).ToListAsync(), total, page = p, pageSize = s };
    }
}
