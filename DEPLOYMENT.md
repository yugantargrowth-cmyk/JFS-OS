# JFS-OS Deployment & Operations Guide

## Required Vercel Environment Variables
Configure these in Vercel Project Settings (`whitewolf251501-2827s-projects/jfs-os`) or via `vercel env add`:

| Variable | Required | Purpose |
|----------|----------|---------|
| `JFS_AUTH_SECRET` | Yes | 32+ char random secret for HMAC-SHA256 session cookies |
| `JFS_ADMIN_USERNAME` | Yes | Admin login username (default: `admin`) |
| `JFS_ADMIN_PASSWORD` | Yes | Admin login password |
| `JFS_STAFF_USERNAME` | Optional | Staff login username (default: `staff`) |
| `JFS_STAFF_PASSWORD` | Optional | Staff login password |
| `SUPABASE_URL` | Yes | Supabase project URL (`https://arqhpjdftkmjrzandlmq.supabase.co`) |
| `SUPABASE_SERVICE_ROLE_KEY` | Yes | Server-side Supabase service role key (never expose to browser) |
| `VAPID_PUBLIC_KEY` | Recommended | Web Push VAPID public key |
| `VAPID_PRIVATE_KEY` | Recommended | Web Push VAPID private key |
| `VAPID_SUBJECT` | Recommended | `mailto:jangidfurniturestudio@gmail.com` |
| `GROQ_API_KEY` | Optional | Groq API key (can also be configured in Integration Settings) |
| `GROQ_MODEL` | Optional | Default `llama-3.3-70b-versatile` or `openai/gpt-oss-120b` |

## Database Migration
Once the Supabase project (`arqhpjdftkmjrzandlmq`) is active/unpaused:
```bash
supabase db push
```
This applies `supabase/migrations/001_initial_schema.sql` idempotently without dropping existing records.

## Build & Deploy
```bash
npm run typecheck
npm test
npm run build
vercel --prod --yes
```
