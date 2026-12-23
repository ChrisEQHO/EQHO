# 20 December 2026: staged audit repair release

This branch is not ready for an automatic production merge.

1. Verify the Vercel preview and run the Vitest suite and TypeScript check.
2. Test the SQL migration in an isolated PostgreSQL database, including service-role permissions and quota bypass attempts; apply to production only after the release gate passes.
3. In a Stripe sandbox first, create an active portal configuration named EQHO Player with metadata `eqho_portal=eqho-player-v1`. Enable invoice history and payment-method updates. Enable cancellation at period end with no proration; disable plan/quantity updates and customer profile edits. Keep the hosted login page disabled. Set the canonical return URL to https://www.eqho-player.com/billing and use the site's privacy policy and terms URLs. Verify portal session creation, trial/paid checkout, parallel clicks, cancellation and resumption in the sandbox. Only then create the equivalent live configuration and verify it by reading it back. Do not change existing live subscription prices or customers.
4. The Supabase Free plan does not include hosted database branching or leaked-password protection. Upgrade only with owner approval; enable the latter in Supabase Auth settings after testing sign-up and reset. Do not bypass authentication.
5. Keep EQHO Music store disabled. Empty service-only catalogue tables are a foundation, not a marketplace launch. Seed test tracks and exercise preview/purchase/download in a sandbox before enabling the feature.
6. Apply the additive database migration before deploying code that calls the new quota RPC. Verify schema/privileges, then check that the production deployment succeeded. No synthetic live mail, charges or cancellations.
