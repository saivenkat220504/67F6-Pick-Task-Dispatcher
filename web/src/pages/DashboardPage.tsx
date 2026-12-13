import { type FormEvent, useEffect, useMemo, useRef, useState } from 'react';

import { fetchAssistantLogs } from '@/features/assistant/assistantSlice';
import {
  clearScannerMessage,
  createTask,
  fetchTasks,
  requeueTask,
  setStatusFilter,
  setWorkerFilter,
  type Task,
  type TaskPriority,
} from '@/features/tasks/tasksSlice';
import { useAppDispatch, useAppSelector } from '@/store/hooks';

function formatLocalTime(iso: string): string {
  return new Date(iso).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function secondsUntil(iso: string, nowMs: number): number {
  return Math.max(0, Math.ceil((new Date(iso).getTime() - nowMs) / 1000));
}

type SortMode = 'dispatch' | 'oldest';

const STATUS_RANK: Record<string, number> = {
  NEEDS_SUPERVISOR: 0,
  QUEUED: 1,
  CLAIMED: 2,
  DONE: 3,
};

export default function DashboardPage() {
  const dispatch = useAppDispatch();
  const { items, statusFilter, workerFilter, loading, error } = useAppSelector((s) => s.tasks);

  const [autoRefresh, setAutoRefresh] = useState(false);
  const [sortMode, setSortMode] = useState<SortMode>('dispatch');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const expiredTriggeredRef = useRef<Set<string>>(new Set());
  const prevStatusRef = useRef<Map<string, string>>(new Map());
  const [flashingIds, setFlashingIds] = useState<Set<string>>(new Set());

  const [orderId, setOrderId] = useState('');
  const [location, setLocation] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('NORMAL');

  const refreshAll = () => {
    dispatch(
      fetchTasks({
        status: statusFilter || undefined,
        worker_id: workerFilter.trim() || undefined,
      }),
    );
  };

  useEffect(() => {
    refreshAll();
  }, [statusFilter, workerFilter]);

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!autoRefresh) return;
    const id = setInterval(refreshAll, 5000);
    return () => clearInterval(id);
  }, [autoRefresh, statusFilter, workerFilter]);

  useEffect(() => {
    const hasNewlyExpired = items.some((t) => {
      if (t.status !== 'CLAIMED' || !t.lease_expires_at) return false;
      const secs = secondsUntil(t.lease_expires_at, nowMs);
      if (secs === 0 && !expiredTriggeredRef.current.has(t.task_id)) {
        expiredTriggeredRef.current.add(t.task_id);
        return true;
      }
      return false;
    });
    if (hasNewlyExpired) {
      refreshAll();
    }
  }, [nowMs, items]);

  useEffect(() => {
    const nextMap = new Map<string, string>();
    const changed = new Set<string>();
    for (const t of items) {
      nextMap.set(t.task_id, t.status);
      const prev = prevStatusRef.current.get(t.task_id);
      if (prev !== undefined && prev !== t.status) {
        changed.add(t.task_id);
      } else if (prev === undefined && prevStatusRef.current.size > 0) {
        changed.add(t.task_id);
      }
    }
    prevStatusRef.current = nextMap;
    if (changed.size > 0) {
      setFlashingIds(changed);
      const timer = setTimeout(() => setFlashingIds(new Set()), 1200);
      return () => clearTimeout(timer);
    }
  }, [items]);

  const counts = items.reduce(
    (acc, t) => {
      acc[t.status] = (acc[t.status] ?? 0) + 1;
      return acc;
    },
    { QUEUED: 0, CLAIMED: 0, DONE: 0, NEEDS_SUPERVISOR: 0 } as Record<string, number>,
  );

  const displayedItems = useMemo(() => {
    if (sortMode === 'oldest') {
      return items;
    }
    return [...items].sort((a: Task, b: Task) => {
      const rankDiff = (STATUS_RANK[a.status] ?? 9) - (STATUS_RANK[b.status] ?? 9);
      if (rankDiff !== 0) return rankDiff;

      if (a.status === 'QUEUED') {
        const aReady = new Date(a.available_at).getTime() <= nowMs ? 0 : 1;
        const bReady = new Date(b.available_at).getTime() <= nowMs ? 0 : 1;
        if (aReady !== bReady) return aReady - bReady;

        const aPri = a.priority === 'URGENT' ? 0 : 1;
        const bPri = b.priority === 'URGENT' ? 0 : 1;
        if (aPri !== bPri) return aPri - bPri;
      }

      if (a.status === 'CLAIMED') {
        const aExp = a.lease_expires_at ? new Date(a.lease_expires_at).getTime() : Infinity;
        const bExp = b.lease_expires_at ? new Date(b.lease_expires_at).getTime() : Infinity;
        if (aExp !== bExp) return aExp - bExp;
      }

      return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
    });
  }, [items, sortMode, nowMs]);

  const queuePositions = useMemo(() => {
    const map = new Map<string, number>();
    let pos = 1;
    for (const t of displayedItems) {
      if (t.status === 'QUEUED' && new Date(t.available_at).getTime() <= nowMs) {
        map.set(t.task_id, pos++);
      }
    }
    return map;
  }, [displayedItems, nowMs]);

  const handleCreate = (e: FormEvent) => {
    e.preventDefault();
    if (!orderId.trim() || !location.trim()) return;
    dispatch(createTask({ order_id: orderId, location, priority })).then((res) => {
      if (res.meta.requestStatus === 'fulfilled') {
        setOrderId('');
        setLocation('');
      }
    });
  };

  const handleResetDemo = async () => {
    await fetch('/api/v1/_test/reset', { method: 'POST' });
    expiredTriggeredRef.current.clear();
    dispatch(clearScannerMessage());
    refreshAll();
    dispatch(fetchAssistantLogs());
  };

  return (
    <div className="dashboard">
      <section className="kpi-header card">
        <div className="kpi-grid">
          <div className="kpi-card kpi-queued">
            <span className="kpi-label">QUEUED</span>
            <span className="kpi-value">{counts.QUEUED}</span>
          </div>
          <div className="kpi-card kpi-claimed">
            <span className="kpi-label">CLAIMED</span>
            <span className="kpi-value">{counts.CLAIMED}</span>
          </div>
          <div className="kpi-card kpi-done">
            <span className="kpi-label">DONE</span>
            <span className="kpi-value">{counts.DONE}</span>
          </div>
          <div className="kpi-card kpi-supervisor">
            <span className="kpi-label">NEEDS SUPERVISOR</span>
            <span className="kpi-value">{counts.NEEDS_SUPERVISOR}</span>
          </div>
        </div>

        <div className="summary-actions">
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={autoRefresh}
              onChange={(e) => setAutoRefresh(e.target.checked)}
            />
            Auto-refresh (5s)
          </label>
          <button type="button" onClick={refreshAll} disabled={loading}>
            {loading ? 'Refreshing...' : 'Refresh'}
          </button>
          <button type="button" onClick={handleResetDemo}>
            Reset Demo Data
          </button>
        </div>
      </section>

      {error && <div className="error card">{error}</div>}

      <section className="card">
        <h3>Create Pick Task</h3>
        <form onSubmit={handleCreate}>
          <div className="row">
            <input
              placeholder="Order ID (e.g. 88001)"
              value={orderId}
              onChange={(e) => setOrderId(e.target.value)}
            />
            <input
              placeholder="Location (e.g. A-01)"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
            />
            <select
              value={priority}
              onChange={(e) => setPriority(e.target.value as TaskPriority)}
            >
              <option value="NORMAL">NORMAL</option>
              <option value="URGENT">URGENT</option>
            </select>
            <button type="submit" className="btn-primary">
              Create
            </button>
          </div>
        </form>
      </section>

      <section className="card">
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: '12px' }}>
          <h3 style={{ margin: 0 }}>Pick Tasks</h3>
          <div className="row" style={{ margin: 0 }}>
            <select
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as SortMode)}
              title="Display order"
            >
              <option value="dispatch">Sort: Dispatch Priority</option>
              <option value="oldest">Sort: Oldest First</option>
            </select>
            <select
              value={statusFilter}
              onChange={(e) => dispatch(setStatusFilter(e.target.value))}
            >
              <option value="">Status: ALL</option>
              <option value="QUEUED">QUEUED</option>
              <option value="CLAIMED">CLAIMED</option>
              <option value="DONE">DONE</option>
              <option value="NEEDS_SUPERVISOR">NEEDS_SUPERVISOR</option>
            </select>
            <input
              placeholder="Filter by worker_id..."
              value={workerFilter}
              onChange={(e) => dispatch(setWorkerFilter(e.target.value))}
            />
          </div>
        </div>

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Order ID</th>
                <th>Location</th>
                <th>Priority</th>
                <th>Status</th>
                <th>Picker</th>
                <th>Attempts</th>
                <th>Claim Expiry</th>
                <th>Created At</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {displayedItems.length === 0 ? (
                <tr>
                  <td colSpan={9} className="muted">
                    No tasks found.
                  </td>
                </tr>
              ) : (
                displayedItems.map((t) => {
                  const claimSecs =
                    t.status === 'CLAIMED' && t.lease_expires_at
                      ? secondsUntil(t.lease_expires_at, nowMs)
                      : null;
                  const backoffSecs =
                    t.status === 'QUEUED' ? secondsUntil(t.available_at, nowMs) : 0;
                  const qPos = queuePositions.get(t.task_id);
                  const rowClasses = [
                    t.priority === 'URGENT' ? 'row-urgent' : '',
                    flashingIds.has(t.task_id) ? 'row-flash' : '',
                  ]
                    .filter(Boolean)
                    .join(' ');

                  const statusClass =
                    t.status === 'DONE'
                      ? 'badge-ok'
                      : t.status === 'NEEDS_SUPERVISOR'
                        ? 'badge-down'
                        : t.status === 'QUEUED'
                          ? 'badge-queued'
                          : 'badge-claimed';

                  return (
                    <tr key={t.task_id} className={rowClasses}>
                      <td className="nowrap">
                        {qPos !== undefined && <span className="badge badge-pos">#{qPos}</span>}
                        {t.order_id}
                      </td>
                      <td className="nowrap">{t.location}</td>
                      <td>
                        <span
                          className={`badge ${t.priority === 'URGENT' ? 'badge-urgent' : ''}`}
                        >
                          {t.priority}
                        </span>
                      </td>
                      <td>
                        <span className={`badge ${statusClass}`}>{t.status}</span>
                      </td>
                      <td>{t.claimed_by ?? '—'}</td>
                      <td>{t.attempts}</td>
                      <td className="nowrap" title={t.lease_expires_at ?? t.available_at}>
                        {claimSecs !== null
                          ? `${claimSecs}s left (${formatLocalTime(t.lease_expires_at!)})`
                          : backoffSecs > 0
                            ? `Retry in ${backoffSecs}s`
                            : '—'}
                      </td>
                      <td className="nowrap" title={t.created_at}>
                        {formatLocalTime(t.created_at)}
                      </td>
                      <td className="nowrap">
                        {t.status === 'NEEDS_SUPERVISOR' && (
                          <button
                            type="button"
                            className="btn-primary"
                            onClick={() => dispatch(requeueTask(t.task_id))}
                          >
                            Requeue
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
