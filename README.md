# Plateback

A zero-dependency food redistribution platform connecting surplus food donors (hostels, restaurants, event halls) with verified NGOs and volunteers before food expires. Built for **Agartala, Tripura**.

## Features
- **Three roles:** **Donor**, **Receiver** (NGO / volunteer), and **Admin**
- **Smart posting & food safety:** Dietary tags (`veg`, `nonveg`, `jain`, `packaged`), allergen badges, prepared time, hygiene declaration, 1-tap **Repost**, GPS map pin picker, and auto-compressed food photos
- **Partial batch claims & atomic locking:** Multiple verified NGOs can split large surpluses inside atomic SQLite transactions without double claims
- **Trust & NGO verification:** Receivers submit registration/Darpan IDs, operating addresses, and certificates (PNG/JPG/WEBP/PDF); admins inspect dossiers, view documents, request changes with feedback, or approve/revoke
- **Verified handover & no-login Rider Pass:** Donors receive a 4-digit Handover PIN; NGOs can assign riders and share a single-purpose `/pass/:token` link so drivers can navigate and verify pickup with the PIN without logging in
- **Ghost-claim protection:** Claims carry a pickup ETA (`pickup_deadline`) and auto-release back to available if uncollected
- **Real-time & mobile-ready:** Server-Sent Events (`/api/events`), browser/sound notifications, WhatsApp share links, optional Telegram webhook alerts, installable PWA (`manifest.webmanifest` + `sw.js`), Light/Dark mode, and English / বাংলা (`EN / বাংলা`) toggle
- **Impact & governance:** Post-pickup ratings, community leaderboard, CO₂e & waste-avoided estimates, printable/downloadable PNG Impact Certificates, admin audit log, CSV report export, and JSON backup download
- **Security:** `scrypt` password hashing, hashed `HttpOnly` session cookies, CSP & security headers, proxy-aware login rate limiting, input validation, and XSS-safe rendering

## Tech stack
- **Backend:** Node.js 22 (built-in `node:http`, `node:sqlite`, `node:crypto`). Zero npm dependencies
- **Database:** SQLite (with automatic schema migrations)
- **Frontend:** Vanilla JavaScript, Leaflet + OpenStreetMap, PWA Service Worker
- **Tests:** Node’s built-in test runner (`node --test`)

## Run it
Requires Node.js 22.5 or newer.

```bash
npm run seed    # creates the database, admin, and demo data
npm start       # http://localhost:3000
npm test        # runs the API & SSE test suite
```

Demo logins (after seeding):

| Role | Email | Password |
|---|---|---|
| Admin | `admin@plateback.local` | `admin12345` |
| Donor | `mess@demo.local` | `demo12345` |
| Receiver (approved) | `asha@demo.local` | `demo12345` |
| Receiver (pending) | `hands@demo.local` | `demo12345` |

### Environment variables
- `PORT`: HTTP port (default `3000`)
- `DB_FILE`: SQLite file path (default `data/plateback.db`)
- `ADMIN_EMAIL`, `ADMIN_PASSWORD`: Initial admin credentials for `npm run seed`
- `NODE_ENV=production`: Enables `Secure` flag on session cookies
- `TRUST_PROXY=1`: Trusts `X-Forwarded-For` for login rate limiting behind reverse proxies
- `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`: Optional Telegram channel/group alerts on new food listings

## API overview
| Method | Path | Who |
|---|---|---|
| GET | `/api/health`, `/api/areas`, `/api/stats`, `/api/impact`, `/api/events` | public |
| POST | `/api/register`, `/api/login`, `/api/logout` | anyone |
| GET / POST | `/api/me` | logged in |
| POST | `/api/receiver/verification` | receiver |
| GET | `/api/users/:id/proof` | admin or owner |
| GET | `/api/listings`, `/api/listings/:id/photo` | logged in |
| POST | `/api/listings` | donor |
| POST | `/api/listings/:id/claim` | verified receiver |
| POST | `/api/claims/:id/volunteer`, `/api/claims/:id/unclaim`, `/api/claims/:id/pickup` | receiver who claimed it |
| POST | `/api/claims/:id/donor-handover`, `/api/listings/:id/cancel` | donor |
| POST | `/api/listings/:id/rate` | receiver who picked it up |
| GET / POST | `/api/pass/:token`, `/api/pass/:token/photo`, `/api/pass/:token/pickup` | rider pass holder |
| GET | `/api/my/certificate` | donor or receiver |
| GET / POST / DELETE | `/api/admin/users`, `/api/admin/users/:id/verify`, `/api/admin/users/:id/reset-password`, `/api/admin/listings`, `/api/admin/listings/:id`, `/api/admin/audit`, `/api/admin/backup` | admin |

## Deploying
Any host that runs Node 22 works (Render, Railway, Fly.io). Mount a persistent disk for `data/` so the SQLite database survives restarts, and set `NODE_ENV=production` and `TRUST_PROXY=1` behind HTTPS proxies.
