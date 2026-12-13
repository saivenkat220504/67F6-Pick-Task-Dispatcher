import { type FormEvent, useEffect, useRef, useState } from 'react';

import {
  confirmAssistantLog,
  fetchAssistantLogs,
  queryAssistant,
} from '@/features/assistant/assistantSlice';
import {
  claimTask,
  clearScannerMessage,
  completeTask,
  createTask,
  failTask,
  fetchTasks,
  heartbeatTask,
  requeueTask,
  setStatusFilter,
  setWorkerFilter,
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

export default function SupervisorPage() {
  const dispatch = useAppDispatch();
  const { items, statusFilter, workerFilter, loading, error, scannerTask, scannerMessage } =
    useAppSelector((s) => s.tasks);
  const {
    logs,
    latestProposal,
    loading: assistantLoading,
    error: assistantError,
  } = useAppSelector((s) => s.assistant);

  const [autoRefresh, setAutoRefresh] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const expiredTriggeredRef = useRef<Set<string>>(new Set());

  // Create Task form
  const [orderId, setOrderId] = useState('');
  const [location, setLocation] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('NORMAL');

  // Test Scanner
  const [workerId, setWorkerId] = useState('anil');
  const [manualTaskId, setManualTaskId] = useState('');
  const [failReason, setFailReason] = useState('');

  // Shift Assistant
  const [prompt, setPrompt] = useState('');

  const refreshAll = () => {
    dispatch(
      fetchTasks({
        status: statusFilter || undefined,
        worker_id: workerFilter.trim() || undefined,
      }),
    );
    dispatch(fetchAssistantLogs());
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
    if (scannerTask) {
      setManualTaskId(scannerTask.task_id);
    } else {
      setManualTaskId('');
    }
  }, [scannerTask]);

  const counts = items.reduce(
    (acc, t) => {
      acc[t.status] = (acc[t.status] ?? 0) + 1;
      return acc;
    },
    { QUEUED: 0, CLAIMED: 0, DONE: 0, NEEDS_SUPERVISOR: 0 } as Record<string, number>,
  );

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

  const handleAskAssistant = (e: FormEvent) => {
    e.preventDefault();
    if (!prompt.trim()) return;
    dispatch(queryAssistant(prompt)).then((res) => {
      if (res.meta.requestStatus === 'fulfilled') {
        setPrompt('');
      }
    });
  };

  const handleResetDemo = async () => {
    await fetch('/api/v1/_test/reset', { method: 'POST' });
    expiredTriggeredRef.current.clear();
    dispatch(clearScannerMessage());
    refreshAll();
  };

  const activeTaskId = manualTaskId.trim() || scannerTask?.task_id || '';
  const scannerSecs =
    scannerTask?.lease_expires_at ? secondsUntil(scannerTask.lease_expires_at, nowMs) : null;

  return (
    <div className="dashboard">
      <section className="summary-bar card">
        <div className="summary-counts">
          <span className="stat">
            <strong>QUEUED</strong> {counts.QUEUED}
          </span>
          <span className="stat">
            <strong>CLAIMED</strong> {counts.CLAIMED}
          </span>
          <span className="stat">
            <strong>DONE</strong> {counts.DONE}
          </span>
          <span className="stat stat-warn">
            <strong>NEEDS_SUPERVISOR</strong> {counts.NEEDS_SUPERVISOR}
          </span>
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

      <div className="grid-two">
        <section className="card">
          <h3>Create Pick Task</h3>
          <form onSubmit={handleCreate} className="stack">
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
              <button type="submit">Create</button>
            </div>
          </form>
        </section>

        <section className="card">
          <h3>Test Scanner</h3>
          <div className="row">
            <input
              placeholder="Worker ID (e.g. anil)"
              value={workerId}
              onChange={(e) => {
                setWorkerId(e.target.value);
                dispatch(clearScannerMessage());
              }}
            />
            <button type="button" onClick={() => dispatch(claimTask(workerId))}>
              Claim Next Task
            </button>
          </div>
          <div className="row">
            <input
              placeholder="Active Task ID"
              value={manualTaskId}
              onChange={(e) => setManualTaskId(e.target.value)}
            />
            <input
              placeholder="Fail reason (e.g. empty shelf)"
              value={failReason}
              onChange={(e) => setFailReason(e.target.value)}
            />
          </div>
          <div className="row">
            <button
              type="button"
              disabled={!activeTaskId}
              onClick={() => dispatch(heartbeatTask({ task_id: activeTaskId, worker_id: workerId }))}
            >
              Heartbeat
            </button>
            <button
              type="button"
              disabled={!activeTaskId}
              onClick={() => dispatch(completeTask({ task_id: activeTaskId, worker_id: workerId }))}
            >
              Complete
            </button>
            <button
              type="button"
              disabled={!activeTaskId}
              onClick={() =>
                dispatch(failTask({ task_id: activeTaskId, worker_id: workerId, reason: failReason }))
              }
            >
              Fail
            </button>
          </div>
          {scannerTask && scannerSecs !== null && (
            <p className="muted">
              Active lease for <strong>{scannerTask.order_id}</strong>: {scannerSecs}s left
            </p>
          )}
          {scannerMessage && <p className="muted">{scannerMessage}</p>}
        </section>
      </div>

      <section className="card">
        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
          <h3 style={{ margin: 0 }}>Pick Tasks</h3>
          <div className="row" style={{ margin: 0 }}>
            <select
              value={statusFilter}
              onChange={(e) => dispatch(setStatusFilter(e.target.value))}
            >
              <option value="">ALL</option>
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
              {items.length === 0 ? (
                <tr>
                  <td colSpan={9} className="muted">
                    No tasks found.
                  </td>
                </tr>
              ) : (
                items.map((t) => {
                  const claimSecs =
                    t.status === 'CLAIMED' && t.lease_expires_at
                      ? secondsUntil(t.lease_expires_at, nowMs)
                      : null;
                  const backoffSecs =
                    t.status === 'QUEUED' ? secondsUntil(t.available_at, nowMs) : 0;

                  return (
                    <tr key={t.task_id}>
                      <td className="nowrap">{t.order_id}</td>
                      <td className="nowrap">{t.location}</td>
                      <td>
                        <span
                          className={`badge ${t.priority === 'URGENT' ? 'badge-urgent' : ''}`}
                        >
                          {t.priority}
                        </span>
                      </td>
                      <td>
                        <span
                          className={`badge ${
                            t.status === 'DONE'
                              ? 'badge-ok'
                              : t.status === 'NEEDS_SUPERVISOR'
                                ? 'badge-down'
                                : ''
                          }`}
                        >
                          {t.status}
                        </span>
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
                      <td>
                        {t.status === 'NEEDS_SUPERVISOR' && (
                          <button type="button" onClick={() => dispatch(requeueTask(t.task_id))}>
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

      <section className="card">
        <h3>Shift Assistant</h3>
        <form onSubmit={handleAskAssistant} className="row">
          <input
            style={{ flex: 1 }}
            placeholder='e.g. "anything stuck with Bina?" or "requeue all failed tasks"'
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
          />
          <button type="submit" disabled={assistantLoading}>
            {assistantLoading ? 'Asking...' : 'Ask Assistant'}
          </button>
        </form>
        {assistantError && <p className="error">{assistantError}</p>}

        {latestProposal && (
          <div className="proposal-box">
            <p>
              <strong>Proposal:</strong> {latestProposal.proposal_summary}
            </p>
            {latestProposal.proposed_action.action_type !== 'NONE' &&
              latestProposal.status === 'PROPOSED' && (
                <button
                  type="button"
                  className="btn-confirm"
                  disabled={assistantLoading}
                  onClick={() => dispatch(confirmAssistantLog(latestProposal.log_id))}
                >
                  Confirm & Execute
                </button>
              )}
          </div>
        )}

        <h4>Assistant Log</h4>
        {logs.length === 0 ? (
          <p className="muted">No assistant queries yet.</p>
        ) : (
          <ul className="log-list">
            {logs.map((log) => (
              <li key={log.log_id} className="log-item">
                <div>
                  <strong>{log.prompt}</strong>{' '}
                  <span
                    className={`badge ${log.status === 'CONFIRMED' ? 'badge-ok' : ''}`}
                  >
                    {log.status}
                  </span>
                </div>
                <div className="muted">{log.proposal_summary}</div>
                <div className="muted" style={{ fontSize: '12px' }} title={log.created_at}>
                  {formatLocalTime(log.created_at)}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
