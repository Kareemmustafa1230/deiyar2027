using System.Globalization;
using System.Security.Claims;
using System.Text;
using Microsoft.EntityFrameworkCore;
using MyProject.API.Data;
using MyProject.API.Services;

namespace MyProject.API.Endpoints;

public record VerificationReq(IdDocumentType DocumentType, string DocumentNumber, string FullNameOnDocument, DateOnly? BirthDate, DateOnly? ExpiryDate, string? Nationality, List<Guid> FileIds);
public record DecisionReq(bool Approve, string? Reason);
public record UserStatusReq(bool Active, string? Reason);
public record ReasonReq(string? Reason);

public static class VerificationEndpoints
{
    public static string Mask(string n) => n.Length <= 4 ? new string('•', n.Length) : new string('•', n.Length - 4) + n[^4..];

    /// <summary>Lower-case, no diacritics/tatweel, unified alef/yaa/taa marbuta, single spaces — for comparing names.</summary>
    public static string NormalizeName(string s)
    {
        var sb = new StringBuilder();
        foreach (var ch in s.Normalize(NormalizationForm.FormD))
        {
            if (CharUnicodeInfo.GetUnicodeCategory(ch) == UnicodeCategory.NonSpacingMark || ch == 'ـ') continue;
            sb.Append(ch switch { 'أ' or 'إ' or 'آ' => 'ا', 'ى' => 'ي', 'ة' => 'ه', _ => char.ToLowerInvariant(ch) });
        }
        return string.Join(' ', sb.ToString().Split(' ', StringSplitOptions.RemoveEmptyEntries));
    }

    public static void MapVerification(this WebApplication app)
    {
        var me = app.MapGroup("/api/verification").RequireAuthorization();

        me.MapGet("/", async (ClaimsPrincipal p, AppDb db) =>
        {
            var u = await db.Users.FindAsync(p.UserId());
            var last = await db.Verifications.Where(v => v.UserId == p.UserId()).OrderByDescending(v => v.SubmittedAt).FirstOrDefaultAsync();
            return new
            {
                status = u!.VerificationStatus,
                last = last == null ? null : new { last.DocumentType, number = Mask(last.DocumentNumber), last.FullNameOnDocument, last.Status, last.Reason, last.SubmittedAt, last.ReviewedAt },
            };
        });

        me.MapPost("/", async (VerificationReq r, ClaimsPrincipal p, AppDb db, PrivateFiles files, Notifier notify) =>
        {
            var u = (await db.Users.FindAsync(p.UserId()))!;
            if (u.VerificationStatus is VerificationStatus.Verified) return Results.BadRequest(new { error = "already_verified" });
            if (u.VerificationStatus is VerificationStatus.Pending) return Results.BadRequest(new { error = "already_pending" });
            var number = new string((r.DocumentNumber ?? "").Where(char.IsLetterOrDigit).ToArray()).ToUpperInvariant();
            if (number.Length < 5 || string.IsNullOrWhiteSpace(r.FullNameOnDocument)) return Results.BadRequest(new { error = "missing_fields" });
            if (r.ExpiryDate is { } exp && exp <= DateOnly.FromDateTime(DateTime.UtcNow)) return Results.BadRequest(new { error = "document_expired" });
            if (r.FileIds is not { Count: > 0 }) return Results.BadRequest(new { error = "document_required" });
            if (!await files.OwnsAll(r.FileIds, u.Id)) return Results.BadRequest(new { error = "invalid_files" });
            var v = new IdentityVerification
            {
                UserId = u.Id, DocumentType = r.DocumentType, DocumentNumber = number, FullNameOnDocument = r.FullNameOnDocument.Trim(),
                BirthDate = r.BirthDate, ExpiryDate = r.ExpiryDate, Nationality = r.Nationality, FileIds = r.FileIds,
            };
            db.Verifications.Add(v);
            u.VerificationStatus = VerificationStatus.Pending;
            await db.SaveChangesAsync();
            foreach (var admin in await db.Users.Where(x => x.Role == UserRole.Admin && x.IsActive).Select(x => x.Id).ToListAsync())
                await notify.Send(admin, "طلب توثيق هوية جديد", u.FullName, "verification", $"/admin/verifications?id={v.Id}");
            return Results.Ok(new { v.Id });
        });

        // ---------- Admin ----------
        var g = app.MapGroup("/api/admin").RequireAuthorization(pol => pol.RequireRole("Admin"));

        g.MapGet("/verifications", async (ReviewDecision? status, string? q, int? page, int? pageSize, AppDb db) =>
        {
            var v = db.Verifications.AsQueryable();
            if (status is { } s) v = v.Where(x => x.Status == s);
            if (!string.IsNullOrWhiteSpace(q)) v = v.Where(x => EF.Functions.ILike(x.User!.FullName, $"%{q}%") || x.User.Phone.Contains(q));
            var counts = await db.Verifications.GroupBy(x => x.Status).Select(x => new { status = x.Key, count = x.Count() }).ToListAsync();
            var result = await v.OrderBy(x => x.Status != ReviewDecision.Pending).ThenBy(x => x.SubmittedAt)
                .Select(x => new { x.Id, x.DocumentType, x.FullNameOnDocument, x.Status, x.SubmittedAt, x.ReviewedAt, user = new { x.User!.Id, x.User.FullName, x.User.Phone, x.User.Role } })
                .Page(page, pageSize);
            return new { result, counts };
        });

        g.MapGet("/verifications/{id:guid}", async (Guid id, AppDb db, PrivateFiles files) =>
        {
            var v = await db.Verifications.Include(x => x.User).FirstOrDefaultAsync(x => x.Id == id);
            if (v == null) return Results.NotFound();
            var u = v.User!;
            // The same document number on another account is a strong fraud signal.
            var duplicates = await db.Verifications.Where(x => x.DocumentNumber == v.DocumentNumber && x.UserId != v.UserId)
                .Select(x => new { x.User!.Id, x.User.FullName, x.User.Phone, x.Status }).ToListAsync();
            var history = await db.Verifications.Where(x => x.UserId == v.UserId && x.Id != id).OrderByDescending(x => x.SubmittedAt)
                .Select(x => new { x.Id, x.Status, x.Reason, x.SubmittedAt }).ToListAsync();
            var nameA = NormalizeName(u.FullName); var nameB = NormalizeName(v.FullNameOnDocument);
            var tokensA = nameA.Split(' ').ToHashSet();
            var common = nameB.Split(' ').Count(tokensA.Contains);
            return Results.Ok(new
            {
                v.Id, v.DocumentType, v.DocumentNumber, v.FullNameOnDocument, v.BirthDate, v.ExpiryDate, v.Nationality, v.Status, v.Reason, v.SubmittedAt, v.ReviewedAt,
                files = await files.Views(v.FileIds),
                user = new { u.Id, u.FullName, u.Phone, u.Email, u.BirthDate, u.Role, u.CreatedAt, u.VerificationStatus },
                checks = new
                {
                    nameExact = nameA == nameB,
                    nameCommonParts = common,
                    nameParts = nameB.Split(' ').Length,
                    birthDate = u.BirthDate == null || v.BirthDate == null ? (bool?)null : u.BirthDate == v.BirthDate,
                    expired = v.ExpiryDate != null && v.ExpiryDate <= DateOnly.FromDateTime(DateTime.UtcNow),
                },
                duplicates, history,
            });
        });

        g.MapPost("/verifications/{id:guid}/decision", async (Guid id, DecisionReq r, ClaimsPrincipal p, AppDb db, AuditService audit, Notifier notify) =>
        {
            var v = await db.Verifications.Include(x => x.User).FirstOrDefaultAsync(x => x.Id == id);
            if (v == null) return Results.NotFound();
            if (v.Status != ReviewDecision.Pending) return Results.BadRequest(new { error = "already_decided" });
            if (!r.Approve && string.IsNullOrWhiteSpace(r.Reason)) return Results.BadRequest(new { error = "reason_required" });
            v.Status = r.Approve ? ReviewDecision.Approved : ReviewDecision.Rejected;
            v.Reason = r.Reason?.Trim();
            v.ReviewedById = p.UserId(); v.ReviewedAt = DateTime.UtcNow;
            v.User!.VerificationStatus = r.Approve ? VerificationStatus.Verified : VerificationStatus.Rejected;
            audit.Log(r.Approve ? "verification.approve" : "verification.reject", "user", v.UserId, r.Approve ? "توثيق الهوية" : $"رفض التوثيق: {r.Reason}");
            await db.SaveChangesAsync();
            await notify.Send(v.UserId, r.Approve ? "تم توثيق حسابك ✅" : "لم يُقبل توثيق الهوية",
                r.Approve ? "حسابك موثّق الآن" : $"السبب: {r.Reason}. يمكنك رفع المستند مرة أخرى.", "verification", "/verification");
            return Results.Ok();
        });

        // ---------- Account details & lifecycle ----------
        g.MapGet("/users/{id:guid}", async (Guid id, AppDb db, LedgerService ledger) =>
        {
            var u = await db.Users.FindAsync(id);
            if (u == null) return Results.NotFound();
            var bookings = db.Bookings.Where(b => b.GuestId == id);
            return Results.Ok(new
            {
                u.Id, u.FullName, u.Phone, u.Email, u.Role, u.AvatarUrl, u.Address, u.BirthDate, u.Bio, u.IsActive, u.DisabledReason, u.DeletedAt,
                u.CreatedAt, u.VerificationStatus,
                stats = new
                {
                    bookings = await bookings.CountAsync(),
                    cancelled = await bookings.CountAsync(b => b.Status == BookingStatus.Cancelled),
                    cancelledByGuest = await bookings.CountAsync(b => b.CancelledBy == CancelledBy.Guest),
                    spent = await bookings.Where(b => b.Status != BookingStatus.Cancelled).SumAsync(b => (decimal?)b.Total) ?? 0,
                    properties = await db.Properties.CountAsync(p => p.HostId == id),
                    claimsFiled = await db.Claims.CountAsync(c => c.ClaimantId == id),
                    claimsAgainst = await db.Claims.CountAsync(c => c.RespondentId == id),
                    tickets = await db.Tickets.CountAsync(t => t.UserId == id),
                    rating = await db.GuestRatings.Where(r => r.GuestId == id && !r.IsHidden).AverageAsync(r => (double?)r.Score),
                    balance = await ledger.Balance(id),
                },
                recentBookings = await bookings.OrderByDescending(b => b.CreatedAt).Take(10)
                    .Select(b => new { b.Id, b.Code, b.Status, b.CheckIn, b.CheckOut, b.Total, b.CancelledBy, property = b.Property!.Title }).ToListAsync(),
                verifications = await db.Verifications.Where(v => v.UserId == id).OrderByDescending(v => v.SubmittedAt)
                    .Select(v => new { v.Id, v.DocumentType, v.Status, v.Reason, v.SubmittedAt }).ToListAsync(),
                hostRatings = await db.GuestRatings.Where(r => r.GuestId == id).OrderByDescending(r => r.CreatedAt).Take(10)
                    .Select(r => new { r.Id, r.Score, r.Comment, r.IsHidden, r.CreatedAt, host = r.Host!.FullName }).ToListAsync(),
                history = await db.AuditLogs.Where(a => a.EntityType == "user" && a.EntityId == id.ToString()).OrderByDescending(a => a.CreatedAt).Take(30)
                    .Select(a => new { a.Action, a.ActorName, a.Summary, a.CreatedAt }).ToListAsync(),
            });
        });

        g.MapPost("/users/{id:guid}/status", async (Guid id, UserStatusReq r, ClaimsPrincipal p, AppDb db, AuditService audit, Notifier notify) =>
        {
            var u = await db.Users.FindAsync(id);
            if (u == null || u.DeletedAt != null) return Results.NotFound();
            if (id == p.UserId()) return Results.BadRequest(new { error = "cannot_change_self" });
            if (!r.Active && string.IsNullOrWhiteSpace(r.Reason)) return Results.BadRequest(new { error = "reason_required" });
            u.IsActive = r.Active;
            u.DisabledReason = r.Active ? null : r.Reason!.Trim();
            audit.Log(r.Active ? "user.enable" : "user.disable", "user", id, r.Active ? "تفعيل الحساب" : $"تعطيل الحساب: {r.Reason}");
            await db.SaveChangesAsync();
            return Results.Ok(new { u.IsActive });
        });

        g.MapDelete("/users/{id:guid}", async (Guid id, string? reason, ClaimsPrincipal p, AppDb db, AuditService audit, PrivateFiles files, LedgerService ledger) =>
        {
            var u = await db.Users.FindAsync(id);
            if (u == null || u.DeletedAt != null) return Results.NotFound();
            if (id == p.UserId() || u.Role == UserRole.Admin) return Results.BadRequest(new { error = "cannot_delete_admin" });
            if (string.IsNullOrWhiteSpace(reason)) return Results.BadRequest(new { error = "reason_required" });
            var today = DateOnly.FromDateTime(DateTime.UtcNow);
            if (await db.Bookings.AnyAsync(b => (b.GuestId == id || b.Property!.HostId == id) && b.Status != BookingStatus.Cancelled && b.Status != BookingStatus.Completed && b.CheckOut >= today))
                return Results.Conflict(new { error = "has_active_bookings" });
            if (await db.Claims.AnyAsync(c => (c.ClaimantId == id || c.RespondentId == id) && c.Status == ClaimStatus.UnderReview))
                return Results.Conflict(new { error = "has_open_claims" });
            if (await ledger.Balance(id) != 0) return Results.Conflict(new { error = "has_balance" });

            // Soft delete: wipe personal data and identity documents, keep bookings/ledger rows for the financial history.
            var docIds = (await db.Verifications.Where(v => v.UserId == id).ToListAsync()).SelectMany(v => v.FileIds).ToList();
            await files.Delete(docIds);
            foreach (var v in await db.Verifications.Where(v => v.UserId == id).ToListAsync()) { v.DocumentNumber = "deleted"; v.FileIds = []; }
            audit.Log("user.delete", "user", id, $"حذف الحساب ({u.FullName}): {reason}");
            u.FullName = "حساب محذوف"; u.Phone = $"deleted-{u.Id:N}"; u.Email = null; u.AvatarUrl = null; u.Address = null; u.Bio = null; u.BirthDate = null;
            u.IsActive = false; u.DeletedAt = DateTime.UtcNow; u.DisabledReason = reason;
            await db.Properties.Where(x => x.HostId == id && x.Status == PropertyStatus.Approved).ExecuteUpdateAsync(s => s.SetProperty(x => x.Status, PropertyStatus.Hidden));
            await db.SaveChangesAsync();
            return Results.Ok();
        });
    }
}
