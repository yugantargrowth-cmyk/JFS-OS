# JFS-OS — Master Execution Plan

**Client:** Jangid Furniture Studio (JFS), Ahmedabad  
**Repository:** `yugantargrowth-cmyk/JFS-OS`  
**Audit Date:** 2026-12-23  

---

## 1. Mission Overview

Complete and secure JFS-OS without breaking existing client data or working lead-management flows:
1. **Mission 0 — Audit & Data Safety** (Completed): Full codebase, API, database, security, and live-deployment audit.
2. **Mission 1 — Security & Foundation Repair**:
   - Remove hardcoded VAPID private key from `api/lib/push.ts` and rotate keys.
   - Add authentication & session protection for all CRM, June AI, Partner, Invoice, Payment, Commission, and Push Subscription endpoints.
   - Restrict CORS to explicit allowed origins (no wildcard + credentials reflection).
   - Fix `vercel.json` SPA rewrite so `/api/*` is never shadowed by `/index.html`.
   - Add `PATCH`/`DELETE` support in `/api/leads` (or `/api/leads/[id]`) and make Supabase the authoritative source of truth.
   - Fix `fetchLiveLeads()` merge precedence so server/June updates are not overwritten by stale `localStorage`.
   - Fix June chat history retrieval (`GET /api/june/conversations?conversation_id=...` + UI message loading).
3. **Mission 2 — Customers, Leads & 12-Stage Pipeline Hardening**:
   - Ensure full CRUD sync between frontend and backend for all 12 stages (`Lead` through `Referral` + `Lost`).
   - Preserve offline read/queue safety without overwriting server state.
   - Add Customer profile / multi-project grouping derived cleanly from leads & won orders.
4. **Mission 3 — Partners & Referrals**:
   - Partner management UI (create, edit, deactivate, search, commission rate/type).
   - Assign partner to lead/order in Lead modal and track partner-referred leads.
   - Referral attribution & verification across website/CRM/June AI.
5. **Mission 4 — Invoices, Payments & Commissions**:
   - Invoice creation & management linked to `WON` / `Installation` leads (aligning with JFS standard terms: 40% advance, 50% dispatch, 10% handover).
   - Payment recording (partial/milestone payments, mode, reference, date, receipt status).
   - Commission calculation & payout tracking for assigned partners on won/paid orders.
   - Expose read/summary tools to June AI where appropriate.
6. **Mission 5 — Automated Testing, Verification & Deployment**:
   - Add unit & API integration tests (Vitest) covering auth, lead CRUD, merge logic, June tools, partners, invoices, payments, and commissions.
   - Verify typecheck (`src` and `api`), test suite, production build, and live Vercel deployment.

---

## 2. Data Safety & Migration Strategy

- **Existing Storage Model**: `api/lib/supabase.ts` stores records in `jfs_workspace_records` (`id`, `table_name`, `data`, `created_at`, `updated_at`) for `leads`, `partners`, `june_chat`, `june_actions`, `activity_log`, `push_subscriptions`, and `__knowledge__`.
- **Non-Destructive Approach**:
  - Do **not** drop or truncate `jfs_workspace_records`.
  - Keep `leads`, `partners`, `june_chat`, `june_actions`, `activity_log`, `push_subscriptions` backward-compatible so all existing production rows remain readable.
  - Before any schema change or backfill, export a JSON/CSV snapshot of existing records.
  - New entities (`invoices`, `payments`, `commissions`, `customers` if separated) can either use `jfs_workspace_records` with validated schemas or additive SQL tables with a documented migration script and rollback plan.
