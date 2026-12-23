-- JFS-OS Initial Production Schema & Row Level Security
-- Safe, idempotent migration: preserves all existing production records.

CREATE TABLE IF NOT EXISTS public.jfs_workspace_records (
  id TEXT PRIMARY KEY,
  table_name TEXT NOT NULL,
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes for fast module queries and chronological sorting
CREATE INDEX IF NOT EXISTS idx_jfs_workspace_table_updated
  ON public.jfs_workspace_records (table_name, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_jfs_workspace_data_gin
  ON public.jfs_workspace_records USING GIN (data);

-- Enable Row Level Security (RLS)
ALTER TABLE public.jfs_workspace_records ENABLE ROW LEVEL SECURITY;

-- Drop any legacy permissive policies if they exist
DROP POLICY IF EXISTS "Allow all for anon" ON public.jfs_workspace_records;
DROP POLICY IF EXISTS "Allow all for authenticated" ON public.jfs_workspace_records;
DROP POLICY IF EXISTS "service_role_full_access" ON public.jfs_workspace_records;

-- Strict Policy: Only server-side service_role can access workspace records.
-- Browser clients (anon / authenticated) must go through authenticated Vercel API routes.
CREATE POLICY "service_role_full_access"
  ON public.jfs_workspace_records
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- Explicit table comment for documentation
COMMENT ON TABLE public.jfs_workspace_records IS
  'Authoritative multi-module JSONB store for JFS-OS (leads, contacts, partners, invoices, commissions, tasks, projects, campaigns, integrations, activity_log). Protected by RLS; accessed via server-side API routes only.';
