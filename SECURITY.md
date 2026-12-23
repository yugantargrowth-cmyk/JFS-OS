# JFS-OS Security Architecture

## Implemented Controls
1. **Authentication & Session Management**:
   - HMAC-SHA256 signed session tokens stored in `HttpOnly`, `SameSite=Lax`, `Secure` (production) cookies (`jfs_session`).
   - Fail-closed behavior: APIs return `503` if `JFS_AUTH_SECRET` or user credentials are not configured.
   - Timing-safe string comparison (`crypto.timingSafeEqual` over SHA-256 digests).
2. **Role-Based Access Control (RBAC)**:
   - `admin`: Full access including deletions, invoice cancellations, commission approvals/payouts, integration configuration, and full JSON backups.
   - `staff`: Operational CRM, contacts, tasks, projects, campaigns, invoices, and expense recording.
3. **Database & RLS (`supabase/migrations/001_initial_schema.sql`)**:
   - `jfs_workspace_records` has Row Level Security enabled with a `service_role_full_access` policy only. Direct `anon` or `authenticated` browser queries to Supabase are denied.
4. **Secret Protection**:
   - `SUPABASE_SERVICE_ROLE_KEY`, `GROQ_API_KEY`, `VAPID_PRIVATE_KEY`, and `JFS_AUTH_SECRET` are strictly server-side.
   - `GET /api/integrations` masks all stored API keys and secrets (`gsk_••••1234`) before sending to the client.
5. **API Hardening (`api/lib/http.ts`)**:
   - Explicit CORS origin allowlist (no wildcard with credentials).
   - `X-Content-Type-Options: nosniff` and `X-Frame-Options: DENY`.
   - Sliding-window IP/user rate limiting on login, public lead submission, and June AI chat.
   - Input sanitization, Indian 10-digit mobile validation, and optimistic concurrency on lead updates.
