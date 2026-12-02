<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.

View your app in AI Studio: https://ai.studio/apps/ee4e09f7-f6df-471f-a30d-9f0ae56c1459

## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install`
2. Set the `GEMINI_API_KEY` in [.env.local](.env.local) to your Gemini API key
3. Run the app:
   `npm run dev`

## Database and account setup

The app uses MariaDB for persistent league state and user accounts. Create the database and database user in Hosting.com first, then set `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, and `DB_PASSWORD` in the app's environment. On startup, the server creates `ball_out_state`, `ball_out_users`, and `ball_out_auth_sessions` if they do not exist. The app user needs `SELECT`, `INSERT`, `UPDATE`, `DELETE`, and `CREATE` privileges. League data remains in the existing JSON state format inside `ball_out_state`; accounts and sessions are separate tables.

New users register with an email and password, then verify their email using a code delivered by Resend. Passwords are stored as scrypt hashes and account sessions are stored as hashed random tokens. Set `ADMIN_EMAILS` to a comma-separated list of administrator email addresses; only accounts with those emails can use admin-only season payment actions.

## Secure Team Registration

Team registration, paid roster invitations, and season-balance collection use the database accounts, Resend, and Stripe. Copy the placeholders from `.env.example` into your local environment or Hosting.com app settings; never commit live credentials.

- Set `RESEND_API_KEY` and a verified `RESEND_FROM_EMAIL` to deliver team invitations.
- Set `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, and `STRIPE_CURRENCY`. Register `https://YOUR_DOMAIN/api/webhooks/stripe` in Stripe and subscribe to `checkout.session.completed`.
- Set `APP_URL` to the canonical deployed URL.

The captain’s Stripe Checkout session saves a payment method without charging it. Invited players pay their assigned roster share through Stripe Checkout. At season start, an admin-role account can charge only the remaining balance for teams that meet the league’s configured minimum roster size. Stripe webhook signatures are verified before payment state changes are recorded.

## Match score confirmation

Any verified account whose email is on a player roster for either side can report the score from the league schedule. The report remains pending until a verified player from the opposing team accepts it; only then is the match finalized and standings/player match statistics updated. An administrator can still submit an official result directly from the admin scorekeeper.

## Competition phases

When creating or editing a league or tournament, choose league phase only, knockout only, or league phase followed by knockouts. Knockout brackets support 2, 4, or 8 qualifying teams. For a combined competition, the highest-ranked confirmed teams qualify after every configured league-phase fixture is finalized; for a knockout-only competition, confirmed teams are seeded by name. Generate league-phase fixtures one week at a time, then use **Generate Bracket** when the league phase is complete. Knockout winners advance automatically through quarter-finals and semi-finals. Knockout scores must identify a winner; enter the shootout-adjusted score if the match is tied after play.

## League divisions

Administrators can create Male, Female, or Co-Ed leagues. Male and Female divisions accept registrations only from players matching that division; Co-Ed leagues retain their configured roster caps and auto-flip behavior. The Co-Ed Champions Cup only includes Co-Ed leagues.
