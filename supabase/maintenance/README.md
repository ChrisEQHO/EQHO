# Supabase migration reconciliation — 20 December 2026

Production migration history was inspected and the two timestamped migrations were applied and verified. Historic versions 000, 001_add_subscription_columns, and 002_create_deleted_accounts remain unchanged. Duplicate legacy version files are archived below to avoid re-running them. The duration column already exists. The profile trigger, missing profiles, billing columns, signup notifications, and creator-interest table are covered by the timestamped migrations.

The unpublished music-store schema and pricing migrations are preserved in the archive for a separately reviewed rollout. Do not apply them or enable payments until the data model and permissions are approved. The standalone billing-grant script has been superseded by the applied migration.

No customer rows were removed. No published store catalog entries or payments were created.
