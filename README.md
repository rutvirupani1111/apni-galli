# Apni Galli (अपनी गली)

**A free website for a small business.** A home baker, a tutor, a mehendi artist or a boutique gets a website at `/w/<handle>` that shows their work, takes bookings and orders, answers questions and collects email sign-ups. Everything customers send lands in one inbox for the owner. The drawings of a little street are decoration; every action is an ordinary button, form or list.

Live: https://apni-galli.vercel.app · three demo shops: [Meethi Rasoi](https://apni-galli.vercel.app/w/meethi-rasoi) (orders), [Taal Studio](https://apni-galli.vercel.app/w/taal-studio) (bookings), [Rangrez Mehendi](https://apni-galli.vercel.app/w/rangrez-mehendi) (questions). Whatever you send on a demo shop shows up in your own [demo inbox](https://apni-galli.vercel.app/demo/galla), where you answer it as the owner. The steps are on [/demo](https://apni-galli.vercel.app/demo).

## Features

**The website (what customers see)**

- **Home**: what the shop is, whether it is open now (from the owner's hours, holidays and time zone), and the main button: Book, Order or Ask a question.
- **Gallery**: the owner's work, one page per piece, with "Ask about this" (or "Reserve this piece" for a boutique).
- **Book**: bookings that cannot clash. A Postgres exclusion constraint guards every seat, a chosen time is held for 10 minutes while the customer adds their name, and buffers, seats, minimum notice, calendar files, change of time and cancel all work. A change of time keeps a confirmed booking until the shop confirms the new time.
- **Order**: orders with a daily stock limit per item and pickup day, plus a UPI link and QR code, so the money goes straight to the owner. One person can order at most 5 of a limited item a day, and an order nobody confirmed or marked paid gives its stock back after 12 hours.
- **Updates**: email sign-ups with a confirmation email, a consent record and one-click unsubscribe. On a real shop it shows only once email sending is set up.
- **Links**, **About** and **Contact**: useful links with click counts, the owner's story, and WhatsApp, phone, address and a map.
- **Plain version** (`/w/<handle>/plain`, or `?plain=1` on any page): the same content and every form as plain HTML that works with JavaScript off.
- **Status page** for every question, order and booking: when the shop has read it, its replies, the shop's reason if it declined, and the PAID stamp. The share button sends a separate read-only link. A customer can delete their own message or order; a paid or confirmed order keeps the shop's record and only loses the customer's name, contact and note.

**The inbox (the owner's side)**

- One list for every question, order, booking, cancellation and sign-up, with counts that always match the list behind them.
- Reply, confirm, decline (with a reason the customer sees), mark paid, archive and block. Each action shows at once, is saved straight away, and can be undone; it also works offline and is sent when the network is back.
- Swipe on a phone, keyboard shortcuts on a laptop, saved views, CSV export and phone notifications (Web Push).

**Studio**

- Making a website takes five short steps (business, name and web address, hours, design, account), and the drawing builds itself as you answer.
- An editor with undo, publishing with a list of what changed, copying another website's layout (never its text or photos), Insights (views, button taps and conversions per page), and a one-time recovery code to set a new password without email.

## Stack

- Next.js 16 (App Router, server actions, `next/og` share images), React 19, TypeScript
- Tailwind CSS 4 with CSS tokens, and two Google fonts through `next/font`: Mukta for text and Rozha One for headings, both with Devanagari
- Neon serverless Postgres in production, PGlite for local runs; raw SQL migrations in `lib/migrations.ts`, applied on first connection
- zod for every public input; no animation library: motion is CSS `linear()` springs, the Web Animations API and view transitions
- MapLibre GL JS 6 on OpenFreeMap vector tiles (no key, no account) for the Contact page map, repainted from the shop's colours in `lib/mapstyle.ts`; it and its worker (`/map/worker.mjs`, copied from the package at build time) load only after a tap

## Data and security

- Every table enables and forces row level security in the migration that creates it. Each transaction runs `SET LOCAL ROLE galli_app` with `app.owner_id` and `app.role`, so the policies always apply.
- Owners sign in with email and password (scrypt hashes, httpOnly session cookie). A forgotten password is reset with a one-time recovery code made in the Studio (stored as a scrypt hash).
- Visitor writes go through zod validation, a honeypot, and Postgres token buckets that are spent only after the request is valid: 5 per IP and 5 per sender per shop and form in 10 minutes (10 on demo shops), and 50 successful writes per shop and form an hour. When a shop hits its hourly budget the owner is emailed an alert instead of visitors failing silently.
- Conversions are counted on the server inside the write that made them; the browser beacon can only report views and CTA taps.
- Demo shops are scoped per visitor: their questions, orders, bookings, stock and blocks belong to one demo session and are deleted after a day.
- Shop pages are incremental static: rendered once, served from the CDN, refreshed every 5 minutes or on publish. Live status and stock come from a small `/api/w/<handle>/live` island.

## Free setup

Everything runs on free tiers; no card is needed.

1. **Database**: create a free project on [Neon](https://neon.tech) and copy its connection string.
2. **Repo**: fork or clone this repository.
3. **Hosting**: import it on [Vercel](https://vercel.com) (Hobby) and set the environment variables below. Vercel installs and builds on its servers.
4. **First visit**: the first request applies the migrations and seeds the three demo shops.
5. **Tick**: `vercel.json` declares the `galli-tick` schedule (Vercel Schedules, beta), which calls `/api/cron/tick` every 15 minutes in `Asia/Kolkata`. That is 96 runs a day, about 2,900 of the 5,000 runs a Hobby team gets per billing period, and the budget is shared by every project on the team. Expired holds clear within about 30 minutes. Once email is set up, booking reminders arrive between 2 h 30 min and 2 h before the slot (and between 24 h 30 min and 24 h), and the owner's daily summary goes out between 08:00 and about 08:30 their time.

| Variable | Needed | What it does |
| --- | --- | --- |
| `DATABASE_URL` | yes | Neon Postgres. Without it the app runs on a local PGlite folder (`.data/galli`). |
| `TOKEN_HMAC_SECRET` | recommended | Signs newsletter confirm and unsubscribe links. Any long random string. Without it one is made once and kept in the database. |
| `CRON_SECRET` | yes | Bearer for `/api/cron/tick`. Vercel Schedules sends it automatically. Without it the tick refuses every run. |
| `PUBLIC_URL` | optional | The site's address for share images and email links. On Vercel the production address is used when it is empty. |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | optional | Phone notifications for the inbox (Web Push). |
| `RESEND_API_KEY`, `MAIL_FROM` | optional | Sends email through Resend's free tier. Without them every email is kept in `outbox_emails`, shown to the owner in Settings, the Updates page stays hidden, and the site never promises an email it cannot send. |
| `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` | leave empty | The server can check a Cloudflare Turnstile token, but the forms do not show the widget yet, so a secret key here would block every form. |

Locally: `pnpm install` and `pnpm dev` (port 3690) run on PGlite with no setup.

## Known limits

- **Email**: without Resend keys nothing is emailed: no confirmations, reminders, daily summaries, owner alerts or sign-up emails. Replies and status live on each customer's status page, and customers can add a confirmed booking to their calendar.
- **Bot check**: forms rely on the honeypot and the rate limits. There is no CAPTCHA until the forms show the Turnstile widget.
- **Tick**: every 15 minutes, and on Hobby each run can arrive up to 15 minutes late, so reminders are accurate to about half an hour. Vercel Schedules is in beta and its limits may change. A run past the team's 5,000 a period is skipped, not billed.
- **Map**: tiles come from OpenFreeMap (free, no key, no SLA). If they fail, or the phone has no WebGL2, the Contact page shows a painted card with the landmark and the same direction buttons.
- **Payments**: UPI intent only. Apni Galli never holds money, and an order counts as paid only when the owner taps "Mark paid".
- **Hosting**: Vercel Hobby is for non-commercial use. Move to a paid or other host before a real seller takes orders.
