import React, { useState, useMemo } from 'react';
import { Upload, Download, X, FileSpreadsheet, AlertTriangle, CheckCircle2, Database } from 'lucide-react';
import { Lead } from '../lib/types';
import { exportLeadsToCsv } from '../lib/leadStore';
import { AuthUser } from '../lib/auth';

interface DataManagementModalProps {
  isOpen: boolean;
  onClose: () => void;
  leads: Lead[];
  user: AuthUser;
  onImportComplete: () => Promise<void>;
}

const TARGET_FIELDS = [
  { key: 'customer_name', label: 'Customer Name *' },
  { key: 'phone', label: 'Phone Number *' },
  { key: 'email', label: 'Email' },
  { key: 'city_area', label: 'City / Area' },
  { key: 'service', label: 'Service' },
  { key: 'budget', label: 'Budget' },
  { key: 'source', label: 'Source' },
  { key: 'stage', label: 'Stage' },
  { key: 'next_action', label: 'Next Action' },
  { key: 'next_follow_up_date', label: 'Follow-up Date (YYYY-MM-DD)' },
  { key: 'quote_amount', label: 'Quote Amount' },
  { key: 'notes', label: 'Notes' }
];

function parseCsvText(text: string): { headers: string[]; rows: string[][] } {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) return { headers: [], rows: [] };

  const parseLine = (line: string): string[] => {
    const result: string[] = [];
    let current = '';
    let inQuotes = false;
    const delimiter = line.includes('\t') && !line.includes(',') ? '\t' : ',';

    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === delimiter && !inQuotes) {
        result.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
    result.push(current.trim());
    return result;
  };

  const headers = parseLine(lines[0]);
  const rows = lines.slice(1).map(parseLine);
  return { headers, rows };
}

function normalizePhone(raw: string): string {
  const digits = String(raw || '').replace(/[^0-9]/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length >= 10) return digits.slice(-10);
  return digits;
}

export default function DataManagementModal({
  isOpen,
  onClose,
  leads,
  user,
  onImportComplete
}: DataManagementModalProps) {
  const [headers, setHeaders] = useState<string[]>([]);
  const [rawRows, setRawRows] = useState<string[][]>([]);
  const [fieldMap, setFieldMap] = useState<Record<string, string>>({});
  const [duplicateMode, setDuplicateMode] = useState<'skip' | 'update' | 'create_new'>('skip');
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<{
    summary: { total: number; created: number; updated: number; skipped: number; failedCount: number };
    failed: Array<{ rowNumber: number; customer_name?: string; phone?: string; reason: string }>;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const existingPhones = useMemo(() => {
    const set = new Set<string>();
    leads.forEach((l) => set.add(normalizePhone(l.phone)));
    return set;
  }, [leads]);

  const mappedObjects = useMemo(() => {
    return rawRows.map((row) => {
      const obj: Record<string, string> = {};
      for (const f of TARGET_FIELDS) {
        const sourceCol = fieldMap[f.key];
        if (sourceCol) {
          const idx = headers.indexOf(sourceCol);
          if (idx >= 0) obj[f.key] = row[idx] || '';
        }
      }
      return obj;
    });
  }, [rawRows, headers, fieldMap]);

  const validationPreview = useMemo(() => {
    let valid = 0;
    let invalid = 0;
    let duplicates = 0;
    for (const r of mappedObjects) {
      const name = (r.customer_name || '').trim();
      const phone = normalizePhone(r.phone || '');
      if (name.length < 2 || !/^[6-9]\d{9}$/.test(phone)) {
        invalid++;
      } else {
        valid++;
        if (existingPhones.has(phone)) duplicates++;
      }
    }
    return { valid, invalid, duplicates };
  }, [mappedObjects, existingPhones]);

  if (!isOpen) return null;

  function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    setError(null);
    setImportResult(null);
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || '');
      if (file.name.endsWith('.json')) {
        try {
          const parsed = JSON.parse(text);
          const arr = Array.isArray(parsed) ? parsed : parsed.leads || [];
          if (!Array.isArray(arr) || arr.length === 0) {
            setError('JSON file must contain an array of lead objects.');
            return;
          }
          const keys = Array.from(new Set(arr.flatMap((o: any) => Object.keys(o || {}))));
          setHeaders(keys);
          setRawRows(arr.map((o: any) => keys.map((k) => String(o?.[k] ?? ''))));
          const autoMap: Record<string, string> = {};
          for (const f of TARGET_FIELDS) {
            const match = keys.find((k) => k.toLowerCase() === f.key.toLowerCase());
            if (match) autoMap[f.key] = match;
          }
          setFieldMap(autoMap);
        } catch {
          setError('Invalid JSON file.');
        }
        return;
      }

      const { headers: h, rows } = parseCsvText(text);
      if (h.length === 0 || rows.length === 0) {
        setError('CSV/TSV file appears empty.');
        return;
      }
      setHeaders(h);
      setRawRows(rows);
      const autoMap: Record<string, string> = {};
      for (const f of TARGET_FIELDS) {
        const match = h.find((col) => {
          const lc = col.toLowerCase().replace(/[^a-z0-9]/g, '');
          const lk = f.key.toLowerCase().replace(/[^a-z0-9]/g, '');
          return lc === lk || (f.key === 'customer_name' && (lc === 'name' || lc === 'customer')) || (f.key === 'phone' && lc.includes('phone'));
        });
        if (match) autoMap[f.key] = match;
      }
      setFieldMap(autoMap);
    };
    reader.readAsText(file);
  }

  async function handleRunImport() {
    setImporting(true);
    setError(null);
    try {
      const res = await fetch('/api/data?action=import_leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ rows: mappedObjects, duplicateMode })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setError(data.error || 'Import failed.');
      } else {
        setImportResult({ summary: data.summary, failed: data.failed || [] });
        await onImportComplete();
      }
    } catch {
      setError('Network error during import.');
    } finally {
      setImporting(false);
    }
  }

  function downloadErrorCsv() {
    if (!importResult?.failed?.length) return;
    const csv = [
      ['Row', 'Customer Name', 'Phone', 'Error Reason'],
      ...importResult.failed.map((f) => [f.rowNumber, f.customer_name || '', f.phone || '', f.reason])
    ]
      .map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'JFS_Import_Errors.csv';
    a.click();
  }

  async function downloadFullBackup() {
    try {
      const res = await fetch('/api/data?action=backup', { credentials: 'include' });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setError(data.error || 'Backup export failed');
        return;
      }
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `JFS_Full_Backup_${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
    } catch {
      setError('Network error downloading backup.');
    }
  }

  function downloadLeadsJson() {
    const blob = new Blob([JSON.stringify(leads, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `JFS_Leads_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
  }

  function downloadLeadsCsv() {
    const csv = exportLeadsToCsv(leads);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `JFS_Leads_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-card" style={{ maxWidth: '720px' }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <FileSpreadsheet size={18} style={{ color: 'var(--accent-2)' }} /> Data Management: Import, Export & Backup
          </div>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {/* Quick Exports */}
          <div style={{ padding: '12px', borderRadius: '8px', background: 'var(--panel-2)', border: '1px solid var(--border)' }}>
            <strong style={{ fontSize: '13px', display: 'block', marginBottom: '8px' }}>Export & Backup</strong>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <button className="btn btn-secondary btn-sm" onClick={downloadLeadsCsv}>
                <Download size={13} /> Export Leads (CSV / Excel)
              </button>
              <button className="btn btn-secondary btn-sm" onClick={downloadLeadsJson}>
                <Download size={13} /> Export Leads (JSON)
              </button>
              {user.role === 'admin' && (
                <button className="btn btn-primary btn-sm" onClick={downloadFullBackup}>
                  <Database size={13} /> Full Database Backup (JSON)
                </button>
              )}
            </div>
          </div>

          {/* Bulk Import */}
          <div style={{ padding: '12px', borderRadius: '8px', background: 'var(--panel-2)', border: '1px solid var(--border)' }}>
            <strong style={{ fontSize: '13px', display: 'block', marginBottom: '6px' }}>Bulk Import Leads (CSV / Excel CSV / TSV / JSON)</strong>
            <input type="file" accept=".csv,.tsv,.json,.txt" onChange={handleFileUpload} style={{ fontSize: '12.5px' }} />

            {error && (
              <div style={{ marginTop: '8px', color: '#feb2b2', fontSize: '12.5px' }}>{error}</div>
            )}

            {headers.length > 0 && (
              <div style={{ marginTop: '12px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div style={{ fontSize: '12px', color: 'var(--muted)' }}>
                  Loaded <strong>{rawRows.length}</strong> rows. Map your file columns to JFS-OS fields:
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: '8px' }}>
                  {TARGET_FIELDS.map((f) => (
                    <div key={f.key}>
                      <label className="form-label" style={{ fontSize: '11px' }}>{f.label}</label>
                      <select
                        className="form-select"
                        style={{ padding: '4px 8px', fontSize: '12px' }}
                        value={fieldMap[f.key] || ''}
                        onChange={(e) => setFieldMap({ ...fieldMap, [f.key]: e.target.value })}
                      >
                        <option value="">-- Ignore --</option>
                        {headers.map((h) => (
                          <option key={h} value={h}>{h}</option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>

                <div style={{ display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap', padding: '8px 10px', borderRadius: '6px', background: 'rgba(255,255,255,0.03)' }}>
                  <span style={{ fontSize: '12px', color: '#68d391' }}>
                    <CheckCircle2 size={13} style={{ display: 'inline', marginRight: '4px' }} />
                    Valid: {validationPreview.valid}
                  </span>
                  <span style={{ fontSize: '12px', color: '#fc8181' }}>
                    <AlertTriangle size={13} style={{ display: 'inline', marginRight: '4px' }} />
                    Invalid: {validationPreview.invalid}
                  </span>
                  <span style={{ fontSize: '12px', color: '#f6ad55' }}>
                    Duplicates (by phone): {validationPreview.duplicates}
                  </span>
                </div>

                <div className="form-group">
                  <label className="form-label">Duplicate Phone Handling</label>
                  <select
                    className="form-select"
                    value={duplicateMode}
                    onChange={(e) => setDuplicateMode(e.target.value as any)}
                  >
                    <option value="skip">Skip existing leads</option>
                    <option value="update">Update existing leads with mapped fields</option>
                    <option value="create_new">Create new lead anyway</option>
                  </select>
                </div>

                <button
                  className="btn btn-primary btn-sm"
                  disabled={importing || validationPreview.valid === 0}
                  onClick={handleRunImport}
                >
                  <Upload size={13} /> {importing ? 'Importing…' : `Import ${validationPreview.valid} Valid Leads`}
                </button>
              </div>
            )}

            {importResult && (
              <div style={{ marginTop: '10px', padding: '10px', borderRadius: '6px', background: 'rgba(79,184,168,0.12)', border: '1px solid var(--accent-2)', fontSize: '12.5px' }}>
                <div>
                  Import complete: <strong>{importResult.summary.created}</strong> created,{' '}
                  <strong>{importResult.summary.updated}</strong> updated,{' '}
                  <strong>{importResult.summary.skipped}</strong> skipped,{' '}
                  <strong>{importResult.summary.failedCount}</strong> failed.
                </div>
                {importResult.failed.length > 0 && (
                  <button className="btn btn-secondary btn-sm" style={{ marginTop: '8px' }} onClick={downloadErrorCsv}>
                    <Download size={12} /> Download Error Report CSV
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
