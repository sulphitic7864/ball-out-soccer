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
2. Configure the MariaDB settings from [.env.example](.env.example) in your local environment. A MariaDB connection is required to start the app. Set `GEMINI_API_KEY` if you use the AI features.
3. Run the app:
   `npm run dev`

## Database and account setup

The app requires MariaDB for all league state and user accounts in development and production. Create the database and database user in Hosting.com first, then set `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, and `DB_PASSWORD` in the app's environment. Local non-production development may use an empty password only with a localhost database host; production always requires a password. On startup, the server creates `ball_out_state`, `ball_out_users`, and `ball_out_auth_sessions` if they do not exist. The app user needs `SELECT`, `INSERT`, `UPDATE`, `DELETE`, and `CREATE` privileges. League state is read from and saved to MariaDB; the server does not fall back to `data/league-db.json`. An empty database starts with blank league, team, player, venue, staff, and promo-code collections. Existing MariaDB state is preserved.

Admins can upload JPEG, PNG, WebP, GIF, AVIF, or BMP images (up to 5 MB) for leagues, tournaments, pickup soccer, and events, or use an HTTP(S) image URL. Signed-in users can also attach those image types to Community posts when posting is open to everyone; Admin → Community Controls can restrict new posts and pictures to administrators. Uploaded files are stored in `data/uploads/`; preserve and back up that directory when deploying because MariaDB stores the image URL, not the image file.

Visitors create an account with an email and password; new accounts are active immediately without email verification. Configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, and `SMTP_FROM` for password-reset and transactional emails; for Gmail, use `smtp.gmail.com`, your Gmail address, and a Google App Password (not your normal password). Passwords are stored as scrypt hashes and account sessions are stored as hashed random tokens. The `ball_out_users.role` column is the source of truth for access: `user` is a player, `host-admin` is an organizer, and `admin` is the platform owner/Super Admin. Public registration can create only player or host-admin accounts. To bootstrap the first platform owner without direct database access, set `SUPER_ADMIN_EMAIL` in the server environment to the exact email of the verified account that should own the platform. That account can initialize the first Admin from `/admin` using its regular account password and a separate 12+ character Admin password; bootstrap is disabled as soon as any `admin` role exists. Alternatively, assign `admin` to the intended owner's row in `ball_out_users`. Once an owner exists, additional site-owner accounts can be created or promoted from **Admin → Staff & Partners → Admin Access & Passwords**. Admin provisioning updates the database role and revokes the target account's current sessions.

Signed-in users can open the account dashboard from the avatar menu in the public header. It shows registrations linked by account email, player statistics, fee/waiver status, matches, and outstanding team invitations. Players can update their own display name, position, and substitute availability; email, gender, payment and waiver records, and statistics remain managed by their existing account or league workflows. Dashboard shortcuts open the existing schedule/RSVP, team, ride, fee, transfer, and substitute-request tools.

## Local test-data seed

The app stores competition and community data in the JSON payload in `ball_out_state`, not in separate league/player tables. To seed a local database, start the app once so it creates the schema, stop the server, then run [seed-test-data.sql](./database/seed-test-data.sql) in phpMyAdmin and restart the app. The script fills empty collections while preserving the current brand and any non-empty collections, so existing promo codes or waitlist entries do not prevent leagues, teams, players, and matches from being seeded. It contains synthetic `.test` email addresses and no Stripe customer/payment credentials. It does not create login accounts; register test accounts through the app and assign `role='admin'` to the intended test owner in `ball_out_users` to test owner access. Do not run test data against production.

## GitHub Actions CI/CD

The [deployment workflow](./.github/workflows/deploy.yml) type-checks and builds on pull requests and pushes to `main`. A successful push to `main` deploys over SSH, updates the server checkout, installs dependencies, and builds the frontend. On Hosting.com it adds Node.js v22.23.5 from `$HOME/.nvm/versions/node/v22.23.5/bin` to the remote shell's `PATH` and limits the build to one Rayon thread for the hosting resource limit. After the build, it stops the app's `node server.ts` process so Hosting.com's supervisor can restart it automatically. The process match is scoped to this app's start command rather than every Node.js process on the hosting account.

Configure these GitHub repository **Actions secrets**:

- `SSH_HOST`: Hosting.com SSH host name or IP address.
- `SSH_USERNAME`: Hosting.com SSH account name.
- `SSH_PRIVATE_KEY`: private key whose public key is authorized for that account.

Configure these repository **Actions variables**:

- `DEPLOY_PATH`: remote path to the deployed checkout containing `package.json` (absolute or relative to the SSH home directory). The workflow also accepts it as a repository secret for existing setups. If unset in both places, deployment fails safely instead of guessing the path.
- `SSH_PORT`: SSH port; optional, defaults to `22`. It may also be stored as an Actions secret.

The workflow does not pin or verify the SSH server's host key. SSH traffic is encrypted and the private key authenticates the deployment account, but GitHub Actions cannot confirm that it reached the intended server. Use only with a trusted, confirmed `SSH_HOST`; restoring host-key verification is recommended.

Keep the application `.env` on the server; do not commit it or put it in the workflow. The remote checkout must have `origin` pointing to this GitHub repository and be on `main`.

## Tournament configuration

Administrators can set tournament capacity, entry prices, phases, and any knockout qualifier count from 2 to 128 teams. Non-power-of-two brackets automatically assign byes. For custom scheduling, enter chronological `YYYY-MM-DD` dates in the Tournament Event Dates field, one per line. A single date schedules all rounds on the same day; multiple dates support consecutive event days or weekly sessions. League/group sessions use dates first, followed by knockout rounds, with the last date reused for remaining sessions or rounds.

## Secure Team Registration

Team registration, paid roster invitations, and season-balance collection use the database accounts, SMTP, and Stripe. Copy the placeholders from `.env.example` into your local environment or Hosting.com app settings; never commit live credentials.

- Set the SMTP variables to deliver account verification codes and team invitations. The sender address should match an authenticated mailbox; for Gmail, use the same address as `SMTP_USER`.
- Password recovery is available from the public and admin sign-in screens. Users and administrators verify the emailed reset code before setting and confirming a new password. Codes expire after 15 minutes and allow five attempts; local development can use the code printed in the server terminal when `LOCAL_EMAIL_VERIFICATION_FALLBACK` is enabled.
- Set `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_CONNECT_CLIENT_ID`, and `STRIPE_CURRENCY`. In Stripe Connect, enable Standard OAuth and register `https://YOUR_DOMAIN/api/hosting/stripe-connect/callback` as the redirect URL. Register `https://YOUR_DOMAIN/api/webhooks/stripe` as a platform webhook for `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, and `customer.subscription.*`; enable connected-account events and subscribe to `account.updated` and `account.application.deauthorized`.
- Set `APP_URL` to the canonical deployed URL.

The team invite code and join link are issued as soon as a full team is created, so the captain can share them while registrations are pending. Players joining a Stripe-managed team through that link pay their assigned share through Stripe Checkout; email invitations use the same verified payment flow. The team is marked confirmed only after its full fee has been received and the league’s minimum roster size is met. At season start, an admin-role account can charge the remaining balance for teams that meet the roster minimum. Stripe webhook signatures are verified before payment state changes are recorded.

Organizer registration payments use Stripe Connect Standard destination charges: the host receives the payment through their connected Stripe account and the tier percentage is collected as an application fee (Starter 10%, Pro Club 6%, Enterprise 4% by default). The platform pays Stripe processing fees; those fees are separate from the tier percentage and are not waived by the monthly add-on. The platform owner can set tier percentages and the add-on price in Super Admin plan settings. The add-on only waives the application fee after Stripe confirms its subscription; it remains effective through the paid period when canceled at renewal. Validate Connect onboarding, registration payments, refunds, and add-on subscription changes in Stripe test mode before enabling live payments.

## Match score confirmation

Any verified account whose email is on a player roster for either side can report the score from the league schedule. The report remains pending until a verified player from the opposing team accepts it; only then is the match finalized and standings/player match statistics updated. An administrator can still submit an official result directly from the admin scorekeeper.

## Competition phases

When creating or editing a league or tournament, choose whether the event accepts **Free Agents Only** or **Teams & Free Agents**. Free-agent-only events hide full-team registration and reject team creation or team-code joins on the server. Existing events default to accepting both. Also choose league phase only, knockout only, or league phase followed by knockouts. Set team and solo entry fees to `$0` for free registration; free team registration does not require Stripe setup. Capacity can be set to `0` to save an empty/draft competition; registrations stay closed until capacity is raised. Set the minimum roster threshold to `0` if desired; a team still needs at least one player (its captain) to register. Fixtures and brackets require at least two confirmed teams. Knockout brackets accept 2–128 qualifiers and add byes when the count is not a power of two. For a combined competition, the highest-ranked confirmed teams qualify after every configured league-phase fixture is finalized; for a knockout-only competition, confirmed teams are seeded by name. Generate league-phase fixtures one week at a time, then use **Generate Bracket** when the league phase is complete. Knockout winners advance automatically through quarter-finals and semi-finals. Knockout scores must identify a winner; enter the shootout-adjusted score if the match is tied after play.

## League divisions

Administrators can create Male, Female, or Co-Ed leagues. Male and Female divisions accept registrations only from players matching that division; Co-Ed leagues retain their configured roster caps and auto-flip behavior. The Co-Ed Champions Cup only includes Co-Ed leagues.
