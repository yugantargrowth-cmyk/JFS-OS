import { describe, it, expect } from 'vitest';
import { mergeServerAndLocalLeads } from '../src/lib/leadStore';
import { Lead } from '../src/lib/types';

describe('Lead Synchronization Merge Precedence', () => {
  it('prefers authoritative server/June updates over stale localStorage', () => {
    const localLeads: Lead[] = [
      {
        id: 'lead-1',
        customer_name: 'Rajesh Shah',
        phone: '9825012345',
        city_area: 'Satellite',
        service: 'Modular Kitchen',
        source: 'Website Lead',
        stage: 'Lead',
        next_action: 'Initial call',
        next_follow_up_date: '2026-12-20',
        created_at: '2026-12-20T10:00:00.000Z',
        updated_at: '2026-12-20T10:00:00.000Z'
      }
    ];

    const serverLeads: Lead[] = [
      {
        ...localLeads[0],
        stage: 'Site Visit',
        next_action: 'Laser measurement at 4 PM',
        updated_at: '2026-12-23T10:00:00.000Z'
      }
    ];

    const merged = mergeServerAndLocalLeads(serverLeads, localLeads);
    expect(merged).toHaveLength(1);
    expect(merged[0].stage).toBe('Site Visit');
    expect(merged[0].next_action).toBe('Laser measurement at 4 PM');
  });

  it('preserves purely local unsynced leads', () => {
    const localLeads: Lead[] = [
      {
        id: 'lead-offline-1',
        customer_name: 'Offline Walkin',
        phone: '9898011111',
        city_area: 'Bopal',
        service: 'Wardrobes & Storage',
        source: 'Walk-in',
        stage: 'Lead',
        next_action: 'Call back',
        next_follow_up_date: '2026-12-23',
        created_at: '2026-12-23T09:00:00.000Z',
        updated_at: '2026-12-23T09:00:00.000Z'
      }
    ];

    const merged = mergeServerAndLocalLeads([], localLeads);
    expect(merged).toHaveLength(1);
    expect(merged[0].id).toBe('lead-offline-1');
  });
});
