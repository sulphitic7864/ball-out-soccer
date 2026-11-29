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

## Secure Team Registration

Team registration, paid roster invitations, and season-balance collection use Clerk, Resend, Stripe, and persistent PostgreSQL. Copy the placeholders from `.env.example` into your local environment or Vercel project settings; never commit live credentials.

- Set `VITE_CLERK_PUBLISHABLE_KEY` for the frontend and `CLERK_SECRET_KEY` for the server. Configure Clerk’s allowed origins and sign-in options for the deployed app.
- Set `RESEND_API_KEY` and a verified `RESEND_FROM_EMAIL` to deliver team invitations.
- Set `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, and `STRIPE_CURRENCY`. Register `https://YOUR_DOMAIN/api/webhooks/stripe` in Stripe and subscribe to `checkout.session.completed`.
- Set `APP_URL` to the canonical deployed URL and `POSTGRES_URL` to a persistent PostgreSQL connection. Vercel deployments without PostgreSQL remain read-only.
- Set `CLERK_ADMIN_USER_IDS` to a comma-separated allowlist of Clerk user IDs. Only these users can invoke **Start Season & Collect Balances**; the admin PIN alone cannot authorize charges.

The captain’s Stripe Checkout session saves a payment method without charging it. Invited players pay their assigned roster share through Stripe Checkout. At season start, the allowlisted admin action charges only the remaining balance for teams that meet the league’s configured minimum roster size. Stripe webhook signatures are verified before payment state changes are recorded.
