import { insertWorkspaceRecord, isSupabaseConfigured } from './supabase.js';

export interface AuditEventInput {
  actor: string;
  action: string;
  entityType: string;
  entityId?: string;
  summary: string;
  metadata?: Record<string, any>;
}

/**
 * Persists an immutable audit event to `activity_log` when Supabase is configured.
 * Never throws so primary business operations are not blocked by logging failures.
 */
export async function logAuditEvent(input: AuditEventInput): Promise<void> {
  if (!isSupabaseConfigured()) return;
  try {
    await insertWorkspaceRecord('activity_log', {
      actor: input.actor || 'system',
      action: input.action,
      entity_type: input.entityType,
      entity_id: input.entityId || '',
      message: input.summary,
      metadata: input.metadata || {},
      created_at: new Date().toISOString()
    });
  } catch (err) {
    console.warn('[Audit] Failed to persist audit event:', err);
  }
}
