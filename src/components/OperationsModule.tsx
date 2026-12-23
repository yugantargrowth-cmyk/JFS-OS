import React, { useState, useEffect, useMemo } from 'react';
import {
  CheckSquare, Factory, Plus, CheckCircle2, Clock, Trash2, X, ShieldCheck
} from 'lucide-react';
import { StudioTask, ProductionProject, PRODUCTION_STAGES, Lead } from '../lib/types';
import { AuthUser } from '../lib/auth';

interface OperationsModuleProps {
  leads: Lead[];
  user: AuthUser;
}

export default function OperationsModule({ leads, user }: OperationsModuleProps) {
  const [subTab, setSubTab] = useState<'tasks' | 'projects'>('tasks');
  const [tasks, setTasks] = useState<StudioTask[]>([]);
  const [projects, setProjects] = useState<ProductionProject[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [isTaskModalOpen, setIsTaskModalOpen] = useState(false);
  const [taskTitle, setTaskTitle] = useState('');
  const [taskAssignee, setTaskAssignee] = useState(user.displayName);
  const [taskDueDate, setTaskDueDate] = useState(new Date().toISOString().slice(0, 10));
  const [taskPriority, setTaskPriority] = useState<'low' | 'medium' | 'high' | 'urgent'>('medium');
  const [taskLeadId, setTaskLeadId] = useState('');
  const [taskDesc, setTaskDesc] = useState('');

  const [isProjectModalOpen, setIsProjectModalOpen] = useState(false);
  const [projName, setProjName] = useState('');
  const [projLeadId, setProjLeadId] = useState('');
  const [projCustomer, setProjCustomer] = useState('');
  const [projService, setProjService] = useState('Modular Kitchen');
  const [projAssignee, setProjAssignee] = useState('');
  const [projHandover, setProjHandover] = useState('');

  const today = new Date().toISOString().slice(0, 10);

  async function loadOperations() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/operations?type=all', { credentials: 'include' });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setError(data.error || 'Failed to load studio operations');
      } else {
        setTasks(data.tasks || []);
        setProjects(data.projects || []);
      }
    } catch {
      setError('Network error loading studio operations.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadOperations();
  }, []);

  const workloadByAssignee = useMemo(() => {
    const map: Record<string, { open: number; done: number }> = {};
    for (const t of tasks) {
      const key = t.assigned_to || 'Unassigned';
      if (!map[key]) map[key] = { open: 0, done: 0 };
      if (t.status === 'done') map[key].done++;
      else map[key].open++;
    }
    return Object.entries(map);
  }, [tasks]);

  async function handleCreateTask(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const linkedLead = leads.find((l) => l.id === taskLeadId);
    const res = await fetch('/api/operations?type=task', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        title: taskTitle,
        assigned_to: taskAssignee,
        due_date: taskDueDate,
        priority: taskPriority,
        lead_id: linkedLead?.id || '',
        customer_name: linkedLead?.customer_name || '',
        description: taskDesc
      })
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      setError(data.error || 'Failed to create task');
      return;
    }
    setTaskTitle('');
    setTaskDesc('');
    setIsTaskModalOpen(false);
    await loadOperations();
  }

  async function handleTaskStatus(taskId: string, status: 'todo' | 'in_progress' | 'done') {
    await fetch('/api/operations?type=task', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ id: taskId, status })
    });
    await loadOperations();
  }

  async function handleCreateProject(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const linkedLead = leads.find((l) => l.id === projLeadId);
    const res = await fetch('/api/operations?type=project', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        project_name: projName,
        lead_id: linkedLead?.id || '',
        customer_name: projCustomer || linkedLead?.customer_name || '',
        customer_phone: linkedLead?.phone || '',
        service: projService,
        assigned_to: projAssignee,
        target_handover_date: projHandover
      })
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      setError(data.error || 'Failed to create work order');
      return;
    }
    setProjName('');
    setProjCustomer('');
    setIsProjectModalOpen(false);
    await loadOperations();
  }

  async function handleProjectStage(projectId: string, stage: string) {
    await fetch('/api/operations?type=project', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ id: projectId, stage })
    });
    await loadOperations();
  }

  async function handleToggleChecklist(project: ProductionProject, itemId: string) {
    const nextChecklist = project.checklist.map((i) =>
      i.id === itemId ? { ...i, checked: !i.checked } : i
    );
    await fetch('/api/operations?type=project', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ id: project.id, checklist: nextChecklist })
    });
    await loadOperations();
  }

  async function handleDelete(type: 'task' | 'project', id: string) {
    if (!window.confirm('Delete this record?')) return;
    await fetch(`/api/operations?type=${type}&id=${encodeURIComponent(id)}`, {
      method: 'DELETE',
      credentials: 'include'
    });
    await loadOperations();
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: '18px', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Factory size={18} style={{ color: 'var(--accent-2)' }} /> Studio Operations, Tasks & Production
          </h2>
          <p style={{ margin: '2px 0 0', fontSize: '12.5px', color: 'var(--muted)' }}>
            Manage daily tasks, team workload, 6-stage furniture manufacturing, and dispatch QC checklists.
          </p>
        </div>

        <div style={{ display: 'flex', gap: '8px' }}>
          <button className="btn btn-primary btn-sm" onClick={() => setIsTaskModalOpen(true)}>
            <Plus size={14} /> New Task
          </button>
          <button className="btn btn-secondary btn-sm" onClick={() => setIsProjectModalOpen(true)}>
            <Plus size={14} /> New Work Order
          </button>
        </div>
      </div>

      {/* Team Workload Summary */}
      {workloadByAssignee.length > 0 && (
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          {workloadByAssignee.map(([name, counts]) => (
            <div key={name} className="tag-pill" style={{ padding: '5px 10px' }}>
              <strong>{name}:</strong> {counts.open} open · {counts.done} done
            </div>
          ))}
        </div>
      )}

      <div className="filter-tabs">
        <button className={`filter-tab ${subTab === 'tasks' ? 'active' : ''}`} onClick={() => setSubTab('tasks')}>
          <CheckSquare size={14} /> Studio Tasks <span className="tab-count">{tasks.length}</span>
        </button>
        <button className={`filter-tab ${subTab === 'projects' ? 'active' : ''}`} onClick={() => setSubTab('projects')}>
          <Factory size={14} /> Production Work Orders <span className="tab-count">{projects.length}</span>
        </button>
      </div>

      {error && (
        <div style={{ padding: '10px 14px', borderRadius: '8px', background: 'rgba(229,62,62,0.15)', border: '1px solid #fc8181', color: '#feb2b2', fontSize: '13px' }}>
          {error}
        </div>
      )}

      {loading ? (
        <div style={{ padding: '20px', color: 'var(--muted)' }}>Loading studio operations…</div>
      ) : subTab === 'tasks' ? (
        <div className="leads-container">
          {tasks.length === 0 ? (
            <div className="empty-leads">No studio tasks yet. Click "+ New Task" to assign work.</div>
          ) : (
            tasks.map((t) => {
              const isOverdue = t.status !== 'done' && t.due_date < today;
              return (
                <div key={t.id} className={`lead-card ${isOverdue ? 'is-overdue' : ''}`}>
                  <div className="lead-header-row">
                    <div>
                      <div className="lead-cust-name" style={{ textDecoration: t.status === 'done' ? 'line-through' : 'none' }}>
                        {t.title}
                        <span className="tag-pill">{t.priority}</span>
                        {isOverdue && <span className="lead-followup-badge badge-overdue">Overdue</span>}
                      </div>
                      <div className="lead-meta">
                        <span>Assignee: {t.assigned_to}</span>
                        <span><Clock size={11} /> Due: {t.due_date}</span>
                        {t.customer_name && <span>Lead: {t.customer_name}</span>}
                      </div>
                      {t.description && <div style={{ fontSize: '12px', color: 'var(--muted)', marginTop: '4px' }}>{t.description}</div>}
                    </div>
                    <div className="lead-btns">
                      <select
                        className="form-select"
                        style={{ padding: '4px 8px', fontSize: '12px', width: 'auto' }}
                        value={t.status}
                        onChange={(e) => handleTaskStatus(t.id, e.target.value as any)}
                      >
                        <option value="todo">To Do</option>
                        <option value="in_progress">In Progress</option>
                        <option value="done">Done</option>
                      </select>
                      {user.role === 'admin' && (
                        <button className="btn btn-danger btn-sm" onClick={() => handleDelete('task', t.id)}>
                          <Trash2 size={12} />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      ) : (
        <div className="leads-container">
          {projects.length === 0 ? (
            <div className="empty-leads">No production work orders yet. Click "+ New Work Order" to track manufacturing.</div>
          ) : (
            projects.map((p) => (
              <div key={p.id} className="lead-card">
                <div className="lead-header-row">
                  <div>
                    <div className="lead-cust-name">
                      {p.project_name}
                      <span className="tag-pill">{p.stage}</span>
                      {p.dispatch_ready && (
                        <span style={{ fontSize: '11px', padding: '2px 8px', borderRadius: '10px', background: 'rgba(56,161,105,0.2)', color: '#68d391', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                          <ShieldCheck size={11} /> Dispatch Ready
                        </span>
                      )}
                    </div>
                    <div className="lead-meta">
                      <span>Customer: {p.customer_name}</span>
                      <span>Service: {p.service}</span>
                      {p.assigned_to && <span>Supervisor: {p.assigned_to}</span>}
                      {p.target_handover_date && <span>Handover: {p.target_handover_date}</span>}
                    </div>
                  </div>
                  <div className="lead-btns">
                    <select
                      className="form-select"
                      style={{ padding: '4px 8px', fontSize: '12px', width: 'auto' }}
                      value={p.stage}
                      onChange={(e) => handleProjectStage(p.id, e.target.value)}
                    >
                      {PRODUCTION_STAGES.map((st) => (
                        <option key={st} value={st}>{st}</option>
                      ))}
                    </select>
                    {user.role === 'admin' && (
                      <button className="btn btn-danger btn-sm" onClick={() => handleDelete('project', p.id)}>
                        <Trash2 size={12} />
                      </button>
                    )}
                  </div>
                </div>

                {/* Quality Checklist */}
                <div style={{ marginTop: '8px', padding: '8px 10px', borderRadius: '6px', background: 'rgba(255,255,255,0.03)', display: 'flex', flexDirection: 'column', gap: '5px' }}>
                  <strong style={{ fontSize: '11.5px', color: 'var(--muted)' }}>Quality & Dispatch Readiness Checklist</strong>
                  {p.checklist.map((item) => (
                    <label key={item.id} style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={item.checked}
                        onChange={() => handleToggleChecklist(p, item.id)}
                      />
                      <span style={{ color: item.checked ? '#68d391' : 'var(--text)' }}>
                        {item.checked && <CheckCircle2 size={11} style={{ display: 'inline', marginRight: '4px' }} />}
                        {item.label}
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* New Task Modal */}
      {isTaskModalOpen && (
        <div className="modal-overlay" onClick={() => setIsTaskModalOpen(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <form onSubmit={handleCreateTask}>
              <div className="modal-header">
                <div className="modal-title">Create Studio Task</div>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setIsTaskModalOpen(false)}>
                  <X size={15} />
                </button>
              </div>
              <div className="modal-body">
                <div className="form-group">
                  <label className="form-label">Task Title *</label>
                  <input className="form-input" required value={taskTitle} onChange={(e) => setTaskTitle(e.target.value)} />
                </div>
                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">Assigned To</label>
                    <input className="form-input" value={taskAssignee} onChange={(e) => setTaskAssignee(e.target.value)} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Due Date</label>
                    <input type="date" className="form-input" value={taskDueDate} onChange={(e) => setTaskDueDate(e.target.value)} />
                  </div>
                </div>
                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">Priority</label>
                    <select className="form-select" value={taskPriority} onChange={(e) => setTaskPriority(e.target.value as any)}>
                      <option value="low">Low</option>
                      <option value="medium">Medium</option>
                      <option value="high">High</option>
                      <option value="urgent">Urgent</option>
                    </select>
                  </div>
                  <div className="form-group">
                    <label className="form-label">Related Lead (Optional)</label>
                    <select className="form-select" value={taskLeadId} onChange={(e) => setTaskLeadId(e.target.value)}>
                      <option value="">-- None --</option>
                      {leads.map((l) => (
                        <option key={l.id} value={l.id}>{l.customer_name} ({l.phone})</option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="form-group">
                  <label className="form-label">Notes</label>
                  <textarea rows={2} className="form-textarea" value={taskDesc} onChange={(e) => setTaskDesc(e.target.value)} />
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setIsTaskModalOpen(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Create Task</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* New Work Order Modal */}
      {isProjectModalOpen && (
        <div className="modal-overlay" onClick={() => setIsProjectModalOpen(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <form onSubmit={handleCreateProject}>
              <div className="modal-header">
                <div className="modal-title">Create Production Work Order</div>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setIsProjectModalOpen(false)}>
                  <X size={15} />
                </button>
              </div>
              <div className="modal-body">
                <div className="form-group">
                  <label className="form-label">Work Order / Project Name *</label>
                  <input className="form-input" required placeholder="e.g. Satellite 4BHK Modular Kitchen" value={projName} onChange={(e) => setProjName(e.target.value)} />
                </div>
                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">Link WON Lead (Optional)</label>
                    <select
                      className="form-select"
                      value={projLeadId}
                      onChange={(e) => {
                        const id = e.target.value;
                        setProjLeadId(id);
                        const match = leads.find((l) => l.id === id);
                        if (match) {
                          setProjCustomer(match.customer_name);
                          setProjService(match.service);
                        }
                      }}
                    >
                      <option value="">-- Manual Customer --</option>
                      {leads.map((l) => (
                        <option key={l.id} value={l.id}>{l.customer_name} ({l.stage})</option>
                      ))}
                    </select>
                  </div>
                  <div className="form-group">
                    <label className="form-label">Customer Name *</label>
                    <input className="form-input" required value={projCustomer} onChange={(e) => setProjCustomer(e.target.value)} />
                  </div>
                </div>
                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">Service</label>
                    <input className="form-input" value={projService} onChange={(e) => setProjService(e.target.value)} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Supervisor</label>
                    <input className="form-input" value={projAssignee} onChange={(e) => setProjAssignee(e.target.value)} />
                  </div>
                </div>
                <div className="form-group">
                  <label className="form-label">Target Handover Date</label>
                  <input type="date" className="form-input" value={projHandover} onChange={(e) => setProjHandover(e.target.value)} />
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setIsProjectModalOpen(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Create Work Order</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
