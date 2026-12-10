using Microsoft.EntityFrameworkCore;

namespace MyProject.API.Data;

public class AppDb(DbContextOptions<AppDb> options) : DbContext(options)
{
    public DbSet<User> Users => Set<User>();
    public DbSet<DeviceToken> DeviceTokens => Set<DeviceToken>();
    public DbSet<OtpCode> OtpCodes => Set<OtpCode>();
    public DbSet<City> Cities => Set<City>();
    public DbSet<District> Districts => Set<District>();
    public DbSet<PropertyType> PropertyTypes => Set<PropertyType>();
    public DbSet<Lookup> Lookups => Set<Lookup>();
    public DbSet<Property> Properties => Set<Property>();
    public DbSet<PropertyImage> PropertyImages => Set<PropertyImage>();
    public DbSet<Booking> Bookings => Set<Booking>();
    public DbSet<Review> Reviews => Set<Review>();
    public DbSet<Favorite> Favorites => Set<Favorite>();
    public DbSet<PropertyView> PropertyViews => Set<PropertyView>();
    public DbSet<Notification> Notifications => Set<Notification>();
    public DbSet<Offer> Offers => Set<Offer>();
    public DbSet<Service> Services => Set<Service>();
    public DbSet<ServiceBooking> ServiceBookings => Set<ServiceBooking>();
    public DbSet<SupportTicket> Tickets => Set<SupportTicket>();
    public DbSet<Message> Messages => Set<Message>();
    public DbSet<Setting> Settings => Set<Setting>();
    public DbSet<StoredFile> Files => Set<StoredFile>();
    public DbSet<AuditLog> AuditLogs => Set<AuditLog>();
    public DbSet<TicketMessage> TicketMessages => Set<TicketMessage>();
    public DbSet<IdentityVerification> Verifications => Set<IdentityVerification>();
    public DbSet<PropertyDocument> PropertyDocuments => Set<PropertyDocument>();
    public DbSet<CancellationPolicy> CancellationPolicies => Set<CancellationPolicy>();
    public DbSet<CancellationRule> CancellationRules => Set<CancellationRule>();
    public DbSet<CompensationClaim> Claims => Set<CompensationClaim>();
    public DbSet<ClaimItem> ClaimItems => Set<ClaimItem>();
    public DbSet<ClaimEvidence> ClaimEvidence => Set<ClaimEvidence>();
    public DbSet<ClaimMessage> ClaimMessages => Set<ClaimMessage>();
    public DbSet<LedgerEntry> Ledger => Set<LedgerEntry>();
    public DbSet<Transfer> Transfers => Set<Transfer>();
    public DbSet<GuestRating> GuestRatings => Set<GuestRating>();
    public DbSet<PropertyDay> PropertyDays => Set<PropertyDay>();
    public DbSet<PropertyWeekdayPrice> WeekdayPrices => Set<PropertyWeekdayPrice>();
    public DbSet<PropertySeason> PropertySeasons => Set<PropertySeason>();
    public DbSet<PropertyDiscountRule> DiscountRules => Set<PropertyDiscountRule>();
    public DbSet<ChatViolation> ChatViolations => Set<ChatViolation>();
    public DbSet<Payment> Payments => Set<Payment>();
    public DbSet<Coupon> Coupons => Set<Coupon>();
    public DbSet<CouponRedemption> CouponRedemptions => Set<CouponRedemption>();
    public DbSet<OtpSend> OtpSends => Set<OtpSend>();
    public DbSet<LoginEvent> LoginEvents => Set<LoginEvent>();
    public DbSet<PushSubscription> PushSubscriptions => Set<PushSubscription>();
    public DbSet<CalendarFeed> CalendarFeeds => Set<CalendarFeed>();
    public DbSet<ExternalBlock> ExternalBlocks => Set<ExternalBlock>();
    public DbSet<SavedSearch> SavedSearches => Set<SavedSearch>();
    public DbSet<MessageTemplate> MessageTemplates => Set<MessageTemplate>();
    public DbSet<MessageTemplateSent> MessageTemplatesSent => Set<MessageTemplateSent>();
    public DbSet<ConversationArchive> ConversationArchives => Set<ConversationArchive>();
    public DbSet<SearchLog> SearchLogs => Set<SearchLog>();
    public DbSet<ContentPage> ContentPages => Set<ContentPage>();
    public DbSet<FaqItem> Faq => Set<FaqItem>();

    protected override void OnModelCreating(ModelBuilder b)
    {
        b.HasPostgresExtension("postgis");

        b.Entity<User>().HasIndex(u => u.Phone).IsUnique();
        b.Entity<User>().HasIndex(u => u.GoogleId).IsUnique();
        b.Entity<User>().HasIndex(u => u.AppleId).IsUnique();
        b.Entity<DeviceToken>(e => { e.HasIndex(d => d.Token).IsUnique(); e.HasIndex(d => d.UserId); e.Property(d => d.Token).HasMaxLength(512); });
        b.Entity<Property>(e =>
        {
            e.HasIndex(p => p.Code).IsUnique();
            e.HasIndex(p => p.Location).HasMethod("gist");
            e.Property(p => p.Location).HasColumnType("geography (point)");
            e.HasMany(p => p.Lookups).WithMany().UsingEntity("PropertyLookups");
            e.HasMany(p => p.Images).WithOne().HasForeignKey(i => i.PropertyId);
            e.Ignore(p => p.EffectivePrice);
        });
        b.Entity<Booking>(e =>
        {
            e.HasIndex(x => x.Code).IsUnique();
            e.HasIndex(x => new { x.PropertyId, x.CheckIn, x.CheckOut });
            e.Ignore(x => x.Nights); e.Ignore(x => x.HostShare);
        });
        b.Entity<Favorite>().HasKey(f => new { f.UserId, f.PropertyId });
        b.Entity<Setting>().HasKey(s => s.Key);
        b.Entity<Message>().HasOne(m => m.Sender).WithMany().HasForeignKey(m => m.SenderId).OnDelete(DeleteBehavior.Restrict);
        b.Entity<Message>().HasOne(m => m.Receiver).WithMany().HasForeignKey(m => m.ReceiverId).OnDelete(DeleteBehavior.Restrict);
        b.Entity<Property>().HasMany(p => p.Documents).WithOne().HasForeignKey(d => d.PropertyId);
        b.Entity<Property>().HasOne(p => p.CancellationPolicyRef).WithMany().HasForeignKey(p => p.CancellationPolicyId).OnDelete(DeleteBehavior.SetNull);
        b.Entity<SupportTicket>().HasMany(t => t.Messages).WithOne().HasForeignKey(m => m.TicketId);
        b.Entity<SupportTicket>().HasOne(t => t.AssignedTo).WithMany().HasForeignKey(t => t.AssignedToId).OnDelete(DeleteBehavior.SetNull);
        b.Entity<TicketMessage>().HasOne(m => m.Sender).WithMany().HasForeignKey(m => m.SenderId).OnDelete(DeleteBehavior.Restrict);
        b.Entity<AuditLog>(e => { e.HasIndex(a => a.CreatedAt); e.HasIndex(a => new { a.EntityType, a.EntityId }); });
        b.Entity<IdentityVerification>().HasIndex(v => new { v.UserId, v.Status });
        b.Entity<CancellationPolicy>().HasMany(p => p.Rules).WithOne().HasForeignKey(r => r.PolicyId);
        b.Entity<CompensationClaim>(e =>
        {
            e.HasIndex(c => c.Code).IsUnique();
            e.HasOne(c => c.Claimant).WithMany().HasForeignKey(c => c.ClaimantId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne(c => c.Respondent).WithMany().HasForeignKey(c => c.RespondentId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne(c => c.Booking).WithMany().HasForeignKey(c => c.BookingId).OnDelete(DeleteBehavior.Restrict);
            e.HasMany(c => c.Items).WithOne().HasForeignKey(i => i.ClaimId);
            e.HasMany(c => c.Evidence).WithOne().HasForeignKey(i => i.ClaimId);
        });
        b.Entity<LedgerEntry>(e =>
        {
            e.HasIndex(l => new { l.UserId, l.Kind });
            e.HasIndex(l => l.BookingId);
            e.HasOne(l => l.User).WithMany().HasForeignKey(l => l.UserId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne(l => l.Booking).WithMany().HasForeignKey(l => l.BookingId).OnDelete(DeleteBehavior.Restrict);
        });
        b.Entity<Transfer>(e =>
        {
            e.HasIndex(t => t.Code).IsUnique();
            e.HasOne(t => t.Recipient).WithMany().HasForeignKey(t => t.RecipientId).OnDelete(DeleteBehavior.Restrict);
        });
        b.Entity<GuestRating>(e =>
        {
            e.HasIndex(r => r.BookingId).IsUnique();
            e.HasOne(r => r.Host).WithMany().HasForeignKey(r => r.HostId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne(r => r.Guest).WithMany().HasForeignKey(r => r.GuestId).OnDelete(DeleteBehavior.Restrict);
        });
        b.Entity<PropertyDay>(e => { e.HasKey(d => new { d.PropertyId, d.Date }); e.HasOne<Property>().WithMany().HasForeignKey(d => d.PropertyId).OnDelete(DeleteBehavior.Cascade); });
        b.Entity<PropertySeason>(e => { e.HasIndex(x => new { x.PropertyId, x.From, x.To }); e.HasOne<Property>().WithMany().HasForeignKey(x => x.PropertyId).OnDelete(DeleteBehavior.Cascade); });
        b.Entity<PropertyDiscountRule>(e => { e.HasIndex(x => x.PropertyId); e.HasOne<Property>().WithMany().HasForeignKey(x => x.PropertyId).OnDelete(DeleteBehavior.Cascade); });
        b.Entity<PropertyWeekdayPrice>(e => { e.HasKey(x => new { x.PropertyId, x.Weekday }); e.HasOne<Property>().WithMany().HasForeignKey(x => x.PropertyId).OnDelete(DeleteBehavior.Cascade); });
        b.Entity<ChatViolation>().HasIndex(v => new { v.UserId, v.CreatedAt });
        b.Entity<Booking>().HasIndex(x => x.PayoutTransferId);
        b.Entity<Coupon>().HasIndex(x => x.Code).IsUnique();
        b.Entity<CouponRedemption>(e => { e.HasIndex(x => x.BookingId).IsUnique(); e.HasIndex(x => new { x.CouponId, x.UserId }); });
        b.Entity<LedgerEntry>(e =>
        {
            e.HasIndex(x => x.Reference);
            e.HasIndex(x => x.IdempotencyKey).IsUnique().HasFilter("\"IdempotencyKey\" IS NOT NULL");
        });
        b.Entity<Transfer>().HasIndex(x => x.IdempotencyKey).IsUnique().HasFilter("\"IdempotencyKey\" IS NOT NULL");
        b.Entity<Payment>(e => { e.HasIndex(x => x.BookingId); e.HasIndex(x => new { x.Provider, x.ProviderReference }); e.HasIndex(x => new { x.Status, x.ExpiresAt }); e.HasOne(x => x.Booking).WithMany().HasForeignKey(x => x.BookingId).OnDelete(DeleteBehavior.Restrict); });
        b.Entity<ClaimMessage>(e => { e.HasIndex(x => new { x.ClaimId, x.CreatedAt }); e.HasOne(x => x.Sender).WithMany().HasForeignKey(x => x.SenderId).OnDelete(DeleteBehavior.Restrict); });
        b.Entity<OtpSend>().HasIndex(x => new { x.Phone, x.At });
        b.Entity<OtpSend>().HasIndex(x => new { x.Ip, x.At });
        b.Entity<LoginEvent>(e => { e.HasIndex(x => x.DeviceId); e.HasIndex(x => x.Ip); e.HasIndex(x => new { x.UserId, x.At }); });
        b.Entity<PushSubscription>(e => { e.HasIndex(x => x.Endpoint).IsUnique(); e.HasIndex(x => x.UserId); });
        b.Entity<CalendarFeed>().HasOne<Property>().WithMany().HasForeignKey(x => x.PropertyId).OnDelete(DeleteBehavior.Cascade);
        b.Entity<ExternalBlock>(e => { e.HasIndex(x => new { x.PropertyId, x.From, x.To }); e.HasOne<CalendarFeed>().WithMany().HasForeignKey(x => x.FeedId).OnDelete(DeleteBehavior.Cascade); });
        b.Entity<SavedSearch>().HasIndex(x => x.UserId);
        b.Entity<MessageTemplate>().HasIndex(x => x.HostId);
        b.Entity<MessageTemplateSent>().HasKey(x => new { x.TemplateId, x.BookingId });
        b.Entity<ConversationArchive>().HasKey(x => new { x.UserId, x.OtherUserId });
        b.Entity<SearchLog>().HasIndex(x => x.At);
        b.Entity<ContentPage>().HasKey(x => x.Key);
        b.Entity<User>().HasIndex(u => u.ReferralCode).IsUnique().HasFilter("\"ReferralCode\" IS NOT NULL");
        b.Entity<ServiceBooking>().HasOne(s => s.Host).WithMany().HasForeignKey(s => s.HostId).OnDelete(DeleteBehavior.Restrict);
    }
}
