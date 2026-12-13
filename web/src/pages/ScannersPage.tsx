import { useEffect, useState } from 'react';

import {
  claimTask,
  clearScannerMessage,
  completeTask,
  failTask,
  fetchTasks,
  heartbeatTask,
} from '@/features/tasks/tasksSlice';
import { useAppDispatch, useAppSelector } from '@/store/hooks';

function secondsUntil(iso: string, nowMs: number): number {
  return Math.max(0, Math.ceil((new Date(iso).getTime() - nowMs) / 1000));
}

type RushResult = {
  createdCount: number;
  claimedCount: number;
  noTaskCount: number;
  errorCount: number;
  elapsedMs: number;
  zeroDoubleAssignments: boolean;
  maxOnePerPicker: boolean;
  scannerResults: { workerId: string; outcome: string }[];
};

export default function ScannersPage() {
  const dispatch = useAppDispatch();
  const { scannerTask, scannerMessage } = useAppSelector((s) => s.tasks);

  const [nowMs, setNowMs] = useState(() => Date.now());
  const [workerId, setWorkerId] = useState('anil');
  const [manualTaskId, setManualTaskId] = useState('');
  const [failReason, setFailReason] = useState('');

  const [rushScanners, setRushScanners] = useState(5);
  const [rushTasks, setRushTasks] = useState(5);
  const [rushRunning, setRushRunning] = useState(false);
  const [rushResult, setRushResult] = useState<RushResult | null>(null);

  useEffect(() => {
    dispatch(fetchTasks());
  }, []);

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (scannerTask) {
      setManualTaskId(scannerTask.task_id);
    } else {
      setManualTaskId('');
    }
  }, [scannerTask]);

  const handleRunRush = async () => {
    const numScanners = Math.max(1, Math.min(50, rushScanners));
    const numTasks = Math.max(1, Math.min(50, rushTasks));
    const stamp = Date.now().toString().slice(-6);
    setRushRunning(true);
    const t0 = performance.now();

    const createPromises = Array.from({ length: numTasks }, (_, i) =>
      fetch('/api/v1/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          order_id: `RUSH-${stamp}-${i + 1}`,
          location: `R-${String(i + 1).padStart(2, '0')}`,
          priority: i % 2 === 0 ? 'URGENT' : 'NORMAL',
        }),
      }).then((res) => ({ kind: 'create' as const, status: res.status })),
    );

    const claimPromises = Array.from({ length: numScanners }, (_, i) => {
      const wid = `scanner-${i + 1}`;
      return fetch('/api/v1/tasks/claim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ worker_id: wid }),
      }).then(async (res) => {
        if (res.status === 200) {
          const json = await res.json();
          return {
            kind: 'claim' as const,
            workerId: wid,
            status: 200,
            taskId: json.data.task_id as string,
            orderId: json.data.order_id as string,
          };
        }
        return {
          kind: 'claim' as const,
          workerId: wid,
          status: res.status,
          taskId: null as string | null,
          orderId: null as string | null,
        };
      });
    });

    const settled = await Promise.all([...createPromises, ...claimPromises]);
    const elapsedMs = Math.round(performance.now() - t0);

    const createdCount = settled.filter((r) => r.kind === 'create' && r.status === 201).length;
    const claims = settled.filter((r) => r.kind === 'claim');
    const succeeded = claims.filter((c) => c.status === 200 && c.taskId);
    const noTaskCount = claims.filter((c) => c.status === 204).length;
    const errorCount = claims.filter((c) => c.status !== 200 && c.status !== 204).length;

    const claimedTaskIds = succeeded.map((c) => c.taskId!);
    const zeroDoubleAssignments = new Set(claimedTaskIds).size === claimedTaskIds.length;
    const workerCounts = new Map<string, number>();
    for (const c of succeeded) {
      workerCounts.set(c.workerId, (workerCounts.get(c.workerId) ?? 0) + 1);
    }
    const maxOnePerPicker = Array.from(workerCounts.values()).every((n) => n <= 1);

    setRushResult({
      createdCount,
      claimedCount: succeeded.length,
      noTaskCount,
      errorCount,
      elapsedMs,
      zeroDoubleAssignments,
      maxOnePerPicker,
      scannerResults: claims.map((c) => ({
        workerId: c.workerId,
        outcome:
          c.status === 200
            ? `${c.orderId}`
            : c.status === 204
              ? '204 No task'
              : `${c.status} Error`,
      })),
    });
    setRushRunning(false);
    dispatch(fetchTasks());
  };

  const activeTaskId = manualTaskId.trim() || scannerTask?.task_id || '';
  const scannerSecs =
    scannerTask?.lease_expires_at ? secondsUntil(scannerTask.lease_expires_at, nowMs) : null;

  return (
    <div className="dashboard">
      <div className="grid-two">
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
            <button
              type="button"
              className="btn-primary"
              onClick={() => dispatch(claimTask(workerId))}
            >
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
              className="btn-amber"
              disabled={!activeTaskId}
              onClick={() => dispatch(heartbeatTask({ task_id: activeTaskId, worker_id: workerId }))}
            >
              Heartbeat
            </button>
            <button
              type="button"
              className="btn-emerald"
              disabled={!activeTaskId}
              onClick={() => dispatch(completeTask({ task_id: activeTaskId, worker_id: workerId }))}
            >
              Complete
            </button>
            <button
              type="button"
              className="btn-danger"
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

        <section className="card">
          <h3>Shift-Start Rush Simulator</h3>
          <div className="row">
            <label className="checkbox-label">
              Scanners:
              <input
                type="number"
                min={1}
                max={50}
                style={{ width: '68px' }}
                value={rushScanners}
                onChange={(e) => setRushScanners(Number(e.target.value))}
              />
            </label>
            <label className="checkbox-label">
              Tasks:
              <input
                type="number"
                min={1}
                max={50}
                style={{ width: '68px' }}
                value={rushTasks}
                onChange={(e) => setRushTasks(Number(e.target.value))}
              />
            </label>
            <button
              type="button"
              className="btn-primary"
              onClick={handleRunRush}
              disabled={rushRunning}
            >
              {rushRunning ? 'Running Rush...' : 'Run Shift-Start Rush'}
            </button>
          </div>

          {rushResult && (
            <div className="rush-summary">
              <div>
                <strong>Created:</strong> {rushResult.createdCount} |{' '}
                <strong>Claimed:</strong> {rushResult.claimedCount} |{' '}
                <strong>204:</strong> {rushResult.noTaskCount} |{' '}
                <strong>Errors:</strong> {rushResult.errorCount} |{' '}
                <strong>Elapsed:</strong> {rushResult.elapsedMs} ms
              </div>
              <div className="rush-badges">
                <span
                  className={`badge ${rushResult.zeroDoubleAssignments ? 'badge-ok' : 'badge-down'}`}
                >
                  Zero double-assignments: {rushResult.zeroDoubleAssignments ? 'PASS' : 'FAIL'}
                </span>
                <span
                  className={`badge ${rushResult.maxOnePerPicker ? 'badge-ok' : 'badge-down'}`}
                >
                  Max 1 task per picker: {rushResult.maxOnePerPicker ? 'PASS' : 'FAIL'}
                </span>
              </div>
              <ul className="rush-list">
                {rushResult.scannerResults.map((s) => (
                  <li key={s.workerId}>
                    <strong>{s.workerId}</strong> → {s.outcome}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
