using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using MyProject.API.Data;
using MyProject.API.Services;

namespace MyProject.API.Endpoints;

public record ClaimItemReq(string Title, string? Description, decimal Amount, List<Guid>? BeforeFileIds, List<Guid>? AfterFileIds);
public record NewClaimReq(Guid BookingId, string Reason, string Description, List<ClaimItemReq> Items, List<Guid>? DocumentFileIds);
public record ClaimDecisionReq(bool Approve, decimal? Amount, string Reason);

public static class ClaimEndpoints
{
    /// <summary>Hosts must file damage claims within this many hours after the stay ends (enforced here, not left to reviewers).</summary>
    public const int HostClaimWindowHours = 48;

    public record Eligibility(bool Eligible, ClaimantRole? Role, string? Error, string? Reason, DateTime? BookingEndAt, DateTime? DeadlineAt, DateTime Now);

    public static Eligibility Check(Booking b, Guid user, DateTime now)
    {
        var end = CancellationService.LocalToUtc(b.CheckOut, b.Property!.CheckOutTime);
        var start = CancellationService.LocalToUtc(b.CheckIn, b.Property.CheckInTime);
        if (b.Property.HostId == user)
        {
            var deadline = end.AddHours(HostClaimWindowHours);
            if (b.Status is BookingStatus.Cancelled or BookingStatus.PendingPayment)
                return new(false, ClaimantRole.Host, "booking_not_stayed", "لا يمكن تقديم مطالبة على حجز ملغي أو غير مدفوع", end, deadline, now);
            if (now < start)
                return new(false, ClaimantRole.Host, "stay_not_started", "لم تبدأ إقامة الضيف بعد", end, deadline, now);
            if (now > deadline)
                return new(false, ClaimantRole.Host, "claim_window_expired",
                    $"انتهت مهلة المطالبة: انتهى الحجز في {end.AddHours(3):yyyy-MM-dd HH:mm} (توقيت السعودية)، وانتهت المهلة البالغة {HostClaimWindowHours} ساعة في {deadline.AddHours(3):yyyy-MM-dd HH:mm}",
                    end, deadline, now);
            return new(true, ClaimantRole.Host, null, null, end, deadline, now);
        }
        if (b.GuestId == user)
        {
            if (b.Status is BookingStatus.PendingPayment) return new(false, ClaimantRole.Guest, "booking_not_paid", "لم يتم دفع الحجز", end, null, now);
            return new(true, ClaimantRole.Guest, null, null, end, null, now);
        }
        return new(false, null, "not_your_booking", "هذا الحجز لا يخصك", null, null, now);
    }

    static async Task<object> Detail(CompensationClaim c, AppDb db, PrivateFiles files)
    {
        var allFiles = await files.Views(c.Evidence.Select(e => e.FileId));
        FileView? fileView(Guid id) => allFiles.FirstOrDefault(f => f.Id == id);
        return new
        {
            c.Id, c.Code, c.ClaimantRole, c.Reason, c.Description, c.AmountRequested, c.AmountApproved, c.Status,
            c.BookingEndAt, c.DeadlineAt, c.SubmittedAt, c.DecisionReason, c.DecidedAt,
            hoursAfterEnd = Math.Round((c.SubmittedAt - c.BookingEndAt).TotalHours, 1),
            claimant = new { c.Claimant!.Id, c.Claimant.FullName, c.Claimant.Phone },
            respondent = new { c.Respondent!.Id, c.Respondent.FullName, c.Respondent.Phone },
            booking = new
            {
                c.Booking!.Id, c.Booking.Code, c.Booking.CheckIn, c.Booking.CheckOut, c.Booking.Status, c.Booking.Total, c.Booking.Deposit, c.Booking.DepositReleased,
                property = new { c.Booking.Property!.Id, c.Booking.Property.Title, c.Booking.Property.Code },
            },
            items = c.Items.OrderBy(i => i.Id).Select(i => new
            {
                i.Id, i.Title, i.Description, i.Amount,
                before = c.Evidence.Where(e => e.ItemId == i.Id && e.Phase == EvidencePhase.Before).Select(e => fileView(e.FileId)),
                after = c.Evidence.Where(e => e.ItemId == i.Id && e.Phase == EvidencePhase.After).Select(e => fileView(e.FileId)),
            }),
            documents = c.Evidence.Where(e => e.Phase == EvidencePhase.Document).Select(e => fileView(e.FileId)),
        };
    }

    static IQueryable<CompensationClaim> Full(AppDb db) => db.Claims
        .Include(c => c.Items).Include(c => c.Evidence).Include(c => c.Claimant).Include(c => c.Respondent)
        .Include(c => c.Booking).ThenInclude(b => b!.Property).AsSplitQuery();

    public static void MapClaims(this WebApplication app)
    {
        var me = app.MapGroup("/api/claims").RequireAuthorization();

        me.MapGet("/eligibility/{bookingId:guid}", async (Guid bookingId, ClaimsPrincipal p, AppDb db) =>
        {
            var b = await db.Bookings.Include(x => x.Property).FirstOrDefaultAsync(x => x.Id == bookingId);
            if (b == null) return Results.NotFound();
            var e = Check(b, p.UserId(), DateTime.UtcNow);
            return e.Role == null ? Results.NotFound() : Results.Ok(e);
        });

        me.MapGet("/", async (ClaimsPrincipal p, AppDb db) =>
        {
            var uid = p.UserId();
            return await db.Claims.Where(c => c.ClaimantId == uid || c.RespondentId == uid).OrderByDescending(c => c.SubmittedAt).Select(c => new
            {
                c.Id, c.Code, c.ClaimantRole, c.Reason, c.AmountRequested, c.AmountApproved, c.Status, c.SubmittedAt, c.DecisionReason,
                mine = c.ClaimantId == uid, booking = c.Booking!.Code, property = c.Booking.Property!.Title,
                other = c.ClaimantId == uid ? c.Respondent!.FullName : c.Claimant!.FullName,
            }).ToListAsync();
        });

        me.MapGet("/{id:guid}", async (Guid id, ClaimsPrincipal p, AppDb db, PrivateFiles files) =>
        {
            var uid = p.UserId();
            var c = await Full(db).FirstOrDefaultAsync(x => x.Id == id && (x.ClaimantId == uid || x.RespondentId == uid));
            return c == null ? Results.NotFound() : Results.Ok(await Detail(c, db, files));
        });

        me.MapPost("/", async (NewClaimReq r, ClaimsPrincipal p, AppDb db, PrivateFiles files, Notifier notify) =>
        {
            var uid = p.UserId();
            var b = await db.Bookings.Include(x => x.Property).FirstOrDefaultAsync(x => x.Id == r.BookingId);
            if (b == null) return Results.NotFound();
            var now = DateTime.UtcNow;
            var e = Check(b, uid, now);
            if (e.Role == null) return Results.NotFound();
            if (!e.Eligible)
                return Results.Json(new { error = e.Error, reason = e.Reason, bookingEndAt = e.BookingEndAt, deadlineAt = e.DeadlineAt, submittedAt = now }, statusCode: 422);
            if (string.IsNullOrWhiteSpace(r.Reason) || string.IsNullOrWhiteSpace(r.Description)) return Results.BadRequest(new { error = "reason_required" });
            if (r.Items is not { Count: > 0 } || r.Items.Any(i => string.IsNullOrWhiteSpace(i.Title) || i.Amount <= 0))
                return Results.BadRequest(new { error = "items_required" });
            // Host damage claims: every damaged item needs its own before and after evidence.
            if (e.Role == ClaimantRole.Host && r.Items.Any(i => i.BeforeFileIds is not { Count: > 0 } || i.AfterFileIds is not { Count: > 0 }))
                return Results.BadRequest(new { error = "before_after_evidence_required" });
            var allFiles = r.Items.SelectMany(i => (i.BeforeFileIds ?? []).Concat(i.AfterFileIds ?? [])).Concat(r.DocumentFileIds ?? []).ToList();
            if (!await files.OwnsAll(allFiles, uid)) return Results.BadRequest(new { error = "invalid_files" });
            if (await db.Claims.AnyAsync(c => c.BookingId == b.Id && c.ClaimantId == uid && c.Status == ClaimStatus.UnderReview))
                return Results.Conflict(new { error = "claim_already_open" });

            var claim = new CompensationClaim
            {
                Code = $"CL{now:yyMMdd}{Random.Shared.Next(1000, 9999)}", BookingId = b.Id, ClaimantId = uid, ClaimantRole = e.Role.Value,
                RespondentId = e.Role == ClaimantRole.Host ? b.GuestId : b.Property!.HostId,
                Reason = r.Reason.Trim(), Description = r.Description.Trim(), AmountRequested = r.Items.Sum(i => Math.Round(i.Amount, 2)),
                BookingEndAt = e.BookingEndAt!.Value, DeadlineAt = e.DeadlineAt, SubmittedAt = now,
            };
            db.Claims.Add(claim);
            await db.SaveChangesAsync();
            foreach (var i in r.Items)
            {
                var item = new ClaimItem { ClaimId = claim.Id, Title = i.Title.Trim(), Description = i.Description, Amount = Math.Round(i.Amount, 2) };
                db.ClaimItems.Add(item);
                await db.SaveChangesAsync();
                foreach (var f in i.BeforeFileIds ?? []) db.ClaimEvidence.Add(new ClaimEvidence { ClaimId = claim.Id, ItemId = item.Id, Phase = EvidencePhase.Before, FileId = f });
                foreach (var f in i.AfterFileIds ?? []) db.ClaimEvidence.Add(new ClaimEvidence { ClaimId = claim.Id, ItemId = item.Id, Phase = EvidencePhase.After, FileId = f });
            }
            foreach (var f in r.DocumentFileIds ?? []) db.ClaimEvidence.Add(new ClaimEvidence { ClaimId = claim.Id, Phase = EvidencePhase.Document, FileId = f });
            await db.SaveChangesAsync();
            foreach (var admin in await db.Users.Where(u => u.Role == UserRole.Admin && u.IsActive).Select(u => u.Id).ToListAsync())
                await notify.Send(admin, "طلب تعويض جديد", $"{claim.Code} · {claim.AmountRequested:0.##} ر.س", "claim", $"/admin/claims?id={claim.Id}");
            await notify.Send(claim.RespondentId, "يوجد طلب تعويض على حجزك", $"{b.Code}: {claim.Reason}", "claim",
                e.Role == ClaimantRole.Host ? "/claims" : "/host/claims");
            return Results.Ok(new { claim.Id, claim.Code });
        });

        // ---------- Admin ----------
        var g = app.MapGroup("/api/admin/claims").RequireAuthorization(pol => pol.RequireRole("Admin"));

        g.MapGet("/", async (ClaimStatus? status, ClaimantRole? role, string? q, int? page, int? pageSize, AppDb db) =>
        {
            var c = db.Claims.AsQueryable();
            if (status is { } s) c = c.Where(x => x.Status == s);
            if (role is { } r) c = c.Where(x => x.ClaimantRole == r);
            if (!string.IsNullOrWhiteSpace(q))
                c = c.Where(x => x.Code.Contains(q.ToUpper()) || x.Booking!.Code.Contains(q.ToUpper()) || EF.Functions.ILike(x.Claimant!.FullName, $"%{q}%") || EF.Functions.ILike(x.Respondent!.FullName, $"%{q}%"));
            var counts = await db.Claims.GroupBy(x => x.Status).Select(x => new { status = x.Key, count = x.Count() }).ToListAsync();
            var result = await c.OrderBy(x => x.Status != ClaimStatus.UnderReview).ThenByDescending(x => x.SubmittedAt).Select(x => new
            {
                x.Id, x.Code, x.ClaimantRole, x.Reason, x.AmountRequested, x.AmountApproved, x.Status, x.SubmittedAt, x.BookingEndAt, x.DeadlineAt,
                claimant = x.Claimant!.FullName, respondent = x.Respondent!.FullName, booking = x.Booking!.Code, property = x.Booking.Property!.Title,
                evidence = x.Evidence.Count,
            }).Page(page, pageSize);
            return new { result, counts };
        });

        g.MapGet("/{id:guid}", async (Guid id, AppDb db, PrivateFiles files) =>
        {
            var c = await Full(db).FirstOrDefaultAsync(x => x.Id == id);
            if (c == null) return Results.NotFound();
            var history = await db.AuditLogs.Where(a => a.EntityType == "claim" && a.EntityId == id.ToString()).OrderByDescending(a => a.CreatedAt)
                .Select(a => new { a.Action, a.ActorName, a.Summary, a.CreatedAt }).ToListAsync();
            var previousAgainst = await db.Claims.CountAsync(x => x.RespondentId == c.RespondentId && x.Id != id);
            return Results.Ok(new { claim = await Detail(c, db, files), history, previousAgainst });
        });

        g.MapPost("/{id:guid}/decision", async (Guid id, ClaimDecisionReq r, ClaimsPrincipal p, AppDb db, LedgerService ledger, AuditService audit, Notifier notify) =>
        {
            var c = await db.Claims.Include(x => x.Booking).FirstOrDefaultAsync(x => x.Id == id);
            if (c == null) return Results.NotFound();
            if (c.Status != ClaimStatus.UnderReview) return Results.BadRequest(new { error = "already_decided" });
            if (string.IsNullOrWhiteSpace(r.Reason)) return Results.BadRequest(new { error = "reason_required" });
            var actor = p.UserId();
            if (r.Approve)
            {
                var amount = Math.Round(r.Amount ?? c.AmountRequested, 2);
                if (amount <= 0 || amount > c.AmountRequested) return Results.BadRequest(new { error = "invalid_amount" });
                c.AmountApproved = amount;
                c.Status = amount == c.AmountRequested ? ClaimStatus.Approved : ClaimStatus.PartiallyApproved;
                ledger.OnClaimApproved(c, amount, actor);
                if (c.ClaimantRole == ClaimantRole.Guest)
                    ledger.NewTransfer(c.ClaimantId, TransferKind.Compensation, amount, $"تعويض {c.Code}", c.BookingId, c.Id, actor);
            }
            else c.Status = ClaimStatus.Rejected;
            c.DecisionReason = r.Reason.Trim(); c.DecidedById = actor; c.DecidedAt = DateTime.UtcNow;
            audit.Log($"claim.{c.Status.ToString().ToLowerInvariant()}", "claim", id, $"{c.Code}: {c.Status} {(c.AmountApproved is { } a ? $"{a:0.##} ر.س" : "")} — {r.Reason}");
            await db.SaveChangesAsync();
            var text = r.Approve ? $"تمت الموافقة على {c.AmountApproved:0.##} ر.س. {r.Reason}" : $"تم رفض الطلب: {r.Reason}";
            await notify.Send(c.ClaimantId, $"قرار طلب التعويض {c.Code}", text, "claim", c.ClaimantRole == ClaimantRole.Host ? "/host/claims" : "/claims");
            await notify.Send(c.RespondentId, $"قرار طلب التعويض {c.Code}", text, "claim", c.ClaimantRole == ClaimantRole.Host ? "/claims" : "/host/claims");
            return Results.Ok();
        });
    }
}
