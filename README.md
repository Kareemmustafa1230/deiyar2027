# ديار · Diyar

A daily-rental platform for chalets, villas and apartments, built from the spec in `منصةديار.docx`.
It covers four apps in one codebase: guest site, host dashboard, service provider app and admin panel.

| Layer | Stack |
|---|---|
| Frontend | React 19 + Vite, Tailwind v4, Framer Motion, React-Leaflet, Recharts (Arabic RTL / English) |
| Backend | ASP.NET Core Web API (.NET 10), minimal APIs, JWT, SignalR |
| Database | PostgreSQL 18 + PostGIS (EF Core + NetTopologySuite) |

## Run locally

```bash
brew services start postgresql@18          # role postgres/postgres must exist
cd MyProject.API && dotnet run              # http://localhost:5188, creates + seeds the DB on first run
cd frontend && npm run dev                  # http://localhost:5173 (proxies /api, /uploads, /hubs)
```

If the API runs on another port: `API_URL=http://localhost:5190 npm run dev`.

## Publish (one app: site + API)

```bash
dotnet publish MyProject.API -c Release -o publish
```

This builds the React app and puts it in `publish/wwwroot`, so the .NET app serves the website, `/api` and `/hubs` from one port.
Run it on the server with `dotnet MyProject.API.dll`; set `ConnectionStrings__Default` and `Jwt__Key` as environment variables.
Uploaded images go to `wwwroot/uploads` inside the app folder, so keep that folder when you deploy a new version.

## Demo accounts (dev seed)

Log in with a phone number. In Development the OTP is shown in the login dialog.

| Role | Phone |
|---|---|
| Admin | 0500000000 |
| Host | 0500000001 |
| Guest | 0500000002 |
| Service provider | 0500000003 |

## Connecting the outside services

Everything below works in demo mode until its keys are filled in (on the server: `web.config` environment variables).

| Service | Setting(s) | Without it |
|---|---|---|
| WhatsApp login codes & booking messages (Meta Cloud API) | `Messaging__WhatsApp__Token`, `Messaging__WhatsApp__PhoneNumberId`; approved templates `deiyar_otp` (authentication) and `deiyar_update` (one `{{1}}` body) | falls back to SMS |
| SMS (Unifonic / Taqnyat / Twilio) | `Messaging__Sms__Provider` + that provider's key | codes only in the server log (and on screen when `ShowOtpOnScreen=true`) |
| Email | `Messaging__Email__Host/User/Password/From` | no emails |
| Payments (Moyasar, Tamara, Tabby) | `Payments__*` | `Payments__DemoMode=true` simulates them |
| Photo storage (Cloudinary) | `Storage__Cloudinary__CloudName/ApiKey/ApiSecret` | photos on the server disk |
| Error monitoring (Sentry) | `Sentry__Dsn` (API), `VITE_SENTRY_DSN` at build time (site) | off |
| Browser push | optional `Push__VapidPublicKey/PrivateKey` | keys are generated once and kept in Settings |
| ZATCA invoice QR | admin Settings: `seller.name`, `seller.vatNumber` (15 digits), `seller.crNumber` | QR without a VAT number |
| Nightly DB backup | GitHub secret `DATABASE_URL` (workflow `Database backup`) | no backups |

Admin settings also hold: `otpChannel` (whatsapp/sms), `notify.whatsapp|sms|email`, `recommend.*` weights, `requireTourismLicense`,
`autoCompleteBookings`, `referral.welcomePercent|rewardPercent|maxDiscount`.

Not done (needs a contract first): Nafath identity login (via Elm or an approved provider), ZATCA phase-2 clearance (Fatoora onboarding),
native iOS/Android apps (the site installs as a PWA meanwhile).

## Tests

```
dotnet test MyProject.Tests
```
