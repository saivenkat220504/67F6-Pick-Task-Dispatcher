import { useEffect, useState } from 'react';

import { fetchTasks } from '@/features/tasks/tasksSlice';
import { useAppDispatch, useAppSelector } from '@/store/hooks';

type ProbeResult = {
  status: number;
  body: unknown;
  errorLabel: string;
};

function ResultBox({ result }: { result: ProbeResult | null }) {
  if (!result) return null;
  const isOk = result.status >= 200 && result.status < 300;
  const isErr = result.status >= 400;
  const badgeClass = isOk ? 'badge-ok' : isErr ? 'badge-down' : '';
  return (
    <div className="rush-summary" style={{ marginTop: '10px' }}>
      <div>
        <strong>HTTP Status:</strong>{' '}
        <span className={`badge ${badgeClass}`}>{result.status}</span>
        {isOk && (
          <span style={{ marginLeft: '10px', fontWeight: 600, color: '#166534' }}>
            Valid
          </span>
        )}
        {isErr && (
          <span style={{ marginLeft: '10px', fontWeight: 600, color: '#b91c1c' }}>
            {result.errorLabel}
          </span>
        )}
      </div>
      <pre style={{ margin: '8px 0 0', fontSize: '12px', overflowX: 'auto' }}>
        {JSON.stringify(result.body, null, 2)}
      </pre>
    </div>
  );
}

export default function TestingPage() {
  const dispatch = useAppDispatch();
  const { items } = useAppSelector((s) => s.tasks);

  const [t1TaskId, setT1TaskId] = useState('');
  const [t1Worker, setT1Worker] = useState('anil');
  const [t1Res, setT1Res] = useState<ProbeResult | null>(null);

  const [t3TaskId, setT3TaskId] = useState('');
  const [t3Worker, setT3Worker] = useState('outsider-1');
  const [t3Res, setT3Res] = useState<ProbeResult | null>(null);

  const [t4TaskId, setT4TaskId] = useState('');
  const [t4Worker, setT4Worker] = useState('outsider-1');
  const [t4Reason, setT4Reason] = useState('test invalid fail');
  const [t4Res, setT4Res] = useState<ProbeResult | null>(null);

  const [t5aTaskId, setT5aTaskId] = useState('');
  const [t5aRes, setT5aRes] = useState<ProbeResult | null>(null);

  useEffect(() => {
    dispatch(fetchTasks());
  }, []);

  const resolveTaskId = (input: string): string => {
    const trimmed = input.trim();
    const byOrder = items.find((t) => t.order_id === trimmed);
    return byOrder ? byOrder.task_id : trimmed;
  };

  const callApi = async (
    rawId: string,
    action: string,
    errorLabel: string,
    body?: unknown,
  ): Promise<ProbeResult> => {
    const taskId = resolveTaskId(rawId);
    const res = await fetch(`/api/v1/tasks/${encodeURIComponent(taskId)}/${action}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const json = await res.json().catch(() => null);
    dispatch(fetchTasks());
    return { status: res.status, body: json, errorLabel };
  };

  return (
    <div className="dashboard">
      <div className="grid-two">
        <section className="card">
          <h3>Invalid Complete Request Testing</h3>
          <div className="row">
            <input
              placeholder="Task ID (UUID)"
              value={t1TaskId}
              onChange={(e) => setT1TaskId(e.target.value)}
            />
            <input
              placeholder="Worker ID"
              value={t1Worker}
              onChange={(e) => setT1Worker(e.target.value)}
            />
            <button
              type="button"
              className="btn-primary"
              disabled={!t1TaskId}
              onClick={async () =>
                setT1Res(
                  await callApi(t1TaskId, 'complete', 'invalid complete request', {
                    worker_id: t1Worker,
                  }),
                )
              }
            >
              Send Complete Request
            </button>
          </div>
          <ResultBox result={t1Res} />
        </section>

        <section className="card">
          <h3>Invalid Heartbeat Request Testing</h3>
          <div className="row">
            <input
              placeholder="Task ID (UUID)"
              value={t3TaskId}
              onChange={(e) => setT3TaskId(e.target.value)}
            />
            <input
              placeholder="Worker ID"
              value={t3Worker}
              onChange={(e) => setT3Worker(e.target.value)}
            />
            <button
              type="button"
              className="btn-amber"
              disabled={!t3TaskId}
              onClick={async () =>
                setT3Res(
                  await callApi(t3TaskId, 'heartbeat', 'invalid heartbeat request', {
                    worker_id: t3Worker,
                  }),
                )
              }
            >
              Send Heartbeat Request
            </button>
          </div>
          <ResultBox result={t3Res} />
        </section>

        <section className="card">
          <h3>Invalid Fail Request Testing</h3>
          <div className="row">
            <input
              placeholder="Task ID (UUID)"
              value={t4TaskId}
              onChange={(e) => setT4TaskId(e.target.value)}
            />
            <input
              placeholder="Worker ID"
              value={t4Worker}
              onChange={(e) => setT4Worker(e.target.value)}
            />
            <input
              placeholder="Reason"
              value={t4Reason}
              onChange={(e) => setT4Reason(e.target.value)}
            />
            <button
              type="button"
              className="btn-danger"
              disabled={!t4TaskId}
              onClick={async () =>
                setT4Res(
                  await callApi(t4TaskId, 'fail', 'invalid fail request', {
                    worker_id: t4Worker,
                    reason: t4Reason,
                  }),
                )
              }
            >
              Send Fail Request
            </button>
          </div>
          <ResultBox result={t4Res} />
        </section>

        <section className="card">
          <h3>Invalid Requeue Request Testing</h3>
          <div className="row">
            <input
              placeholder="Task ID (UUID)"
              value={t5aTaskId}
              onChange={(e) => setT5aTaskId(e.target.value)}
            />
            <button
              type="button"
              className="btn-primary"
              disabled={!t5aTaskId}
              onClick={async () =>
                setT5aRes(await callApi(t5aTaskId, 'requeue', 'invalid requeue request'))
              }
            >
              Send Requeue Request
            </button>
          </div>
          <ResultBox result={t5aRes} />
        </section>
      </div>
    </div>
  );
}
