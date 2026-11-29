# Apni Galli (अपनी गली)

**A small illustrated street for a small business.** A home baker, a tutor, a mehendi artist or a boutique gets a lane of hand-drawn buildings at `/w/<handle>`, and every building does one real job: bookings, orders, enquiries, a newsletter, links and contact. Everything a visitor sends lands at one front desk, the **Galla**.

Live: https://apni-galli.vercel.app · three demo lanes: [Meethi Rasoi](https://apni-galli.vercel.app/w/meethi-rasoi) (orders), [Taal Studio](https://apni-galli.vercel.app/w/taal-studio) (bookings), [Rangrez Mehendi](https://apni-galli.vercel.app/w/rangrez-mehendi) (enquiry chits). Whatever you send on a demo lane shows up in your own [demo Galla](https://apni-galli.vercel.app/demo/galla), where you answer it as the owner.

## Features

**The lane (what visitors see)**

- **Haveli Gate**: a rolling shutter that tells the truth about whether the shop is open, from the owner's hours, holidays and timezone. When the shop is shut, its letterbox takes an enquiry chit.
- **Shopfront Window**: work shown as a rack of magazine covers, one page per piece, with Sold and Booked stamps and an "Ask about this" or "Reserve this piece" chit.
- **Chai Counter**: bookings that cannot clash. A Postgres exclusion constraint guards every seat, a brass token holds the slot for 10 minutes, and buffers, seats, minimum notice, `.ics` files, reschedule and cancel all work.
- **Menu Board**: orders with a daily stock cap per item and pickup day, plus a UPI intent link and QR, so the money goes straight to the owner. One person can take at most 5 of a capped item a day, and an order nobody confirmed or marked paid gives its stock back after 12 hours.
- **Postbox Corner**: a newsletter with double opt-in, a consent record and one-click unsubscribe.
- **Noticeboard**: links with click counts, scheduled notes and a Linktree import.
- **Workshop Loft** and **Rooftop**: the story, contact details, and a map that loads only after a tap.
- **Plain Lane** (`/w/<handle>/plain`, or `?plain=1` on any building): the same content and every form as plain HTML that works with JavaScript off.
- **Status page** for every chit, order and booking: read receipts, replies, the चुकता (paid) stamp. Its share button sends a separate read-only link, and erasing a chit takes a typed `MITAO`. A paid or confirmed order keeps the seller's record and only loses the visitor's name, contact and note.

**The Galla (the owner's desk)**

- One list for every chit, booking, order and subscriber, with Hisaab counts that always match the list behind them.
- Reply, confirm, decline, "Paisa mila", archive and block, all optimistic with undo; it works offline and syncs when the network is back.
- Swipe on a phone, keyboard shortcuts on a laptop (hidden on touch screens), saved views, CSV export and Web Push.

**Studio**

- Pehla Kadam: four steps to a published lane (trade, name and handle, hours, links), with the street building itself as you answer.
- An editor with undo, publish with a diff summary, remix of any building or lane (the structure only, never the text or photos), and Insights: views, CTA taps and conversions per building.

## Stack

- Next.js 16 (App Router, server actions, `next/og` share images), React 19, TypeScript
- Tailwind CSS 4 with CSS tokens, five Google fonts through `next/font` (Devanagari included)
- Neon serverless Postgres in production, PGlite for local runs; raw SQL migrations in `lib/migrations.ts`, applied on first connection
- zod for every public input; no animation library: motion is CSS `linear()` springs, the Web Animations API and view transitions

## Data and security

- Every table enables and forces row level security in the migration that creates it. Each transaction runs `SET LOCAL ROLE galli_app` with `app.owner_id` and `app.role`, so the policies always apply.
- Owners sign in with email and password (scrypt hashes, httpOnly session cookie).
- Visitor writes go through zod validation, a honeypot, and Postgres token buckets that are spent only after the request is valid: 5 per IP and 5 per sender per lane in 10 minutes, and 50 successful writes per lane an hour. When a lane hits its hourly budget the owner gets an alert instead of visitors failing silently. Turnstile is checked when its keys are set.
- Conversions are counted on the server inside the write that made them; the browser beacon can only report views and CTA taps.
- Demo lanes are scoped per visitor: their chits, bookings, stock and blocks belong to one demo session and are swept after a day.
- Lane pages are incremental static: rendered once, served from the CDN, refreshed every 5 minutes or on publish. Live status and stock come from a small `/api/w/<handle>/live` island.

## Free setup

Everything runs on free tiers; no card is needed.

1. **Database**: create a free project on [Neon](https://neon.tech) and copy its connection string.
2. **Repo**: fork or clone this repository.
3. **Hosting**: import it on [Vercel](https://vercel.com) (Hobby) and set the environment variables below. Vercel installs and builds on its servers.
4. **First visit**: the first request applies the migrations and seeds the three demo lanes.
5. **Cron**: `vercel.json` schedules `/api/cron/tick` once a day (the Hobby limit). For reminders accurate to about 10 minutes, point a free external scheduler at it with the `CRON_SECRET` bearer.

| Variable | Needed | What it does |
| --- | --- | --- |
| `DATABASE_URL` | yes | Neon Postgres. Without it the app runs on a local PGlite folder (`.data/galli`). |
| `TOKEN_HMAC_SECRET` | yes | Signs newsletter and unsubscribe links. Any long random string. |
| `CRON_SECRET` | yes | Bearer for `/api/cron/tick`. Vercel cron sends it automatically. |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | optional | Web Push for the Galla. |
| `RESEND_API_KEY`, `MAIL_FROM` | optional | Sends email through Resend's free tier. Without them every email is kept in `outbox_emails`, shown to the owner in Settings > Daak, and the site never promises an email it cannot send. |
| `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` | optional | Cloudflare Turnstile on public forms (free). |

Locally: `pnpm install` and `pnpm dev` (port 3690) run on PGlite with no setup.

## Known limits

- **Email**: without Resend keys nothing is emailed; replies and status live on each visitor's status link.
- **Cron**: once a day on Vercel Hobby, so booking reminders need an external scheduler to be timely.
- **Payments**: UPI intent only. Apni Galli never holds money, and an order counts as paid only when the owner taps "Paisa mila".
- **Hosting**: Vercel Hobby is for non-commercial use. Move to a paid or other host before a real seller takes orders.
