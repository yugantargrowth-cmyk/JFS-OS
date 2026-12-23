# JFS-OS — Security Report

**Audit Date:** 2026-12-23  
**Status:** Remediated in codebase; pending Vercel environment variable rotation & redeployment.

| ID | Severity | Finding | Remediation Status |
|----|----------|---------|--------------------|
| SEC-01 | **Critical** | Hardcoded VAPID private key in `api/lib/push.ts` | **FIXED** — Removed hardcoded keys; requires `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` env vars. **Action Required:** Generate & set new VAPID keys in Vercel. |
| SEC-02 | **Critical** | Unauthenticated `GET /api/leads` exposing customer PII | **FIXED** — Protected via `requireAuth(req, res, ['admin', 'staff'])`. |
| SEC-03 | **Critical** | Unauthenticated `/api/june/chat` & `/api/june/conversations` | **FIXED** — Protected via `requireAuth` + per-user rate limiting. |
| SEC-04 | **High** | Reflected CORS Origin with `Access-Control-Allow-Credentials: true` | **FIXED** — Replaced with explicit origin allowlist in `api/lib/http.ts`. |
| SEC-05 | **High** | Unauthenticated `/api/push/subscribe` | **FIXED** — Protected via `requireAuth`. |
| SEC-06 | **High** | Missing user/operator authentication & RBAC | **FIXED** — Added HMAC-SHA256 `HttpOnly` session auth (`admin` and `staff` roles) + login rate limiting. |
| SEC-07 | **Medium** | Unauthenticated `POST /api/leads` spam/abuse | **FIXED** — Added IP sliding-window rate limiting + 5-min phone deduplication without leaking existing lead PII. |
| SEC-08 | **Low** | `api/` excluded from `npm run typecheck` | **FIXED** — `npm run typecheck` now checks both `src/` and `api/*.ts`. |
