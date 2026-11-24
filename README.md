<<<<<<< HEAD
# Plateback

A web platform that connects people with surplus food (hostels, restaurants, event halls) to verified NGOs and volunteers, before the food expires. Built for Agartala, Tripura.

## Features
- Three roles: **Donor**, **Receiver** (NGO/volunteer) and **Admin**
- Donors post listings with servings, pickup spot, expiry time and a map pin
- Receivers browse live listings on a map and claim them
- **Trust and safety:** receivers must be approved by an admin before they can claim, and exact pickup addresses stay hidden until then
- **No double claims:** claiming is a single atomic database update, so only one receiver wins
- Listings expire automatically; expired food can’t be claimed
- Live impact counter (meals saved)
- Security: scrypt password hashing, HttpOnly session cookies stored hashed, input validation, login rate limiting, XSS-safe rendering

## Tech stack
- **Backend:** Node.js 22 (built-in `http`, `node:sqlite`, `crypto`). No npm dependencies
- **Database:** SQLite
- **Frontend:** Vanilla JavaScript, Leaflet + OpenStreetMap
- **Tests:** Node’s built-in test runner

## Run it
Requires Node.js 22.5 or newer.

```bash
npm run seed    # creates the database, an admin and demo data
npm start       # http://localhost:3000
npm test        # runs the API tests
```

Demo logins (after seeding):

| Role | Email | Password |
|---|---|---|
| Admin | admin@plateback.local | admin12345 |
| Donor | mess@demo.local | demo12345 |
| Receiver (approved) | asha@demo.local | demo12345 |
| Receiver (pending) | hands@demo.local | demo12345 |

Set `ADMIN_EMAIL` and `ADMIN_PASSWORD` before seeding to use your own admin account. In production set `NODE_ENV=production` (secure cookies) and `PORT`.

## API overview
| Method | Path | Who |
|---|---|---|
| POST | /api/register, /api/login, /api/logout | anyone |
| GET | /api/listings | logged in |
| POST | /api/listings | donor |
| POST | /api/listings/:id/claim | verified receiver |
| POST | /api/listings/:id/pickup | receiver who claimed it |
| POST | /api/listings/:id/cancel | donor |
| GET | /api/admin/users, /api/admin/listings | admin |
| POST | /api/admin/users/:id/verify | admin |

## Deploying
Any host that runs Node 22 works (Render, Railway, Fly.io). Use a persistent disk for the `data/` folder so the SQLite file survives restarts.

## Roadmap
- SMS/email alerts when new food is posted nearby
- Ratings and feedback after pickup
- Volunteer delivery assignment
- Bengali language support
- PostgreSQL option for multi-server hosting
=======
# plateback
>>>>>>> 7357668b0d05d9e4120ba03f1931e0cb3890b8cd
