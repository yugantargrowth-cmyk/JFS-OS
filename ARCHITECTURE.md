# JFS-OS Architecture

## System Overview
Jangid Furniture Studio OS (JFS-OS) is a full-stack Progressive Web App (PWA) built with **React 18 + Vite + TypeScript** on the frontend and **Vercel Serverless Functions (`api/*.ts`)** backed by **Supabase PostgreSQL (`jfs_workspace_records`)** on the backend.

## Core Modules
- **Authentication & RBAC (`api/lib/auth.ts`, `api/auth/*`)**: HMAC-SHA256 `HttpOnly` cookie & Bearer token sessions with `admin` and `staff` roles.
- **CRM & 12-Stage Pipeline (`api/leads.ts`, `src/App.tsx`)**: Full lead lifecycle (`Lead` → `WON` / `Installation` / `Referral` / `Lost`), Indian phone validation, duplicate protection, optimistic concurrency, sorting, and pagination.
- **Contacts Directory (`api/contacts.ts`, `src/components/ContactsModule.tsx`)**: Strictly separated storage for Referral Partners, Builders & Interior Designers, and Other Business Contacts (distinct from Customer Leads).
- **Data Management (`api/data.ts`, `src/components/DataManagementModal.tsx`)**: Bulk CSV/TSV/JSON import with field mapping, validation preview, duplicate handling (`skip`, `update`, `create_new`), error CSV export, and admin full-database JSON backup.
- **Integration & Settings Hub (`api/integrations.ts`, `src/components/SettingsHub.tsx`)**: Server-side credential storage (masked to browser), live connection tests for Supabase, Groq AI, WhatsApp, Website Lead Capture, Web Push, and Google Sheets.
- **June AI Assistant (`api/june/chat.ts`, `api/june/conversations.ts`, `src/components/JuneWorkspace.tsx`)**: Groq-powered operations assistant with 12 database-backed CRM/Finance/Partner tools and persistent conversation history.
- **Studio Operations (`api/operations.ts`, `src/components/OperationsModule.tsx`)**: Studio tasks with workload tracking and 6-stage production work orders (`Design` → `Installation`) with Quality & Dispatch Readiness checklists.
- **WhatsApp Outreach (`api/campaigns.ts`, `src/components/OutreachModule.tsx`)**: Audience-separated Level 1 Click-to-Chat (`wa.me`) campaigns with template variables and manual progress tracking.
- **Invoicing, Expenses & Partners (`api/invoices.ts`, `api/expenses.ts`, `api/partners.ts`, `api/commissions.ts`)**: GST-compliant invoicing, partial payments, credit notes, expense logs, partner attribution, and deterministic commission calculation/payouts.
- **Executive Overview & Audit (`api/audit.ts`, `api/health.ts`, `src/components/DashboardModule.tsx`)**: Live revenue, receivables, expenses, conversion metrics, and immutable `activity_log` feed.

## Database Schema
Defined in `supabase/migrations/001_initial_schema.sql`:
- `public.jfs_workspace_records` (`id`, `table_name`, `data JSONB`, `created_at`, `updated_at`) with composite `(table_name, updated_at DESC)` and GIN `data` indexes, protected by strict Row Level Security (`service_role` only).
