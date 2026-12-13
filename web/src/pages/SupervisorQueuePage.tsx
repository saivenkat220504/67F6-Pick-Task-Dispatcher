import { useEffect, useState } from 'react';

import { fetchTasks, requeueTask } from '@/features/tasks/tasksSlice';
import { useAppDispatch, useAppSelector } from '@/store/hooks';

function formatLocalTime(iso: string): string {
  return new Date(iso).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export default function SupervisorQueuePage() {
  const dispatch = useAppDispatch();
  const { items, loading, error } = useAppSelector((s) => s.tasks);
  const [banner, setBanner] = useState<string | null>(null);

  const supervisorTasks = items.filter((t) => t.status === 'NEEDS_SUPERVISOR');

  const refresh = () => {
    dispatch(fetchTasks());
  };

  useEffect(() => {
    refresh();
  }, []);

  const handleRequeue = (taskId: string, orderId: string) => {
    setBanner(null);
    dispatch(requeueTask(taskId)).then((res) => {
      if (res.meta.requestStatus === 'fulfilled') {
        setBanner(
          `Task ${orderId} requeued with 0 attempts and original timestamp preserved.`,
        );
      }
    });
  };

  return (
    <div className="dashboard">
      <section className="card">
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: '12px' }}>
          <h3 style={{ margin: 0 }}>Supervisor Attention Queue (NEEDS_SUPERVISOR)</h3>
          <button type="button" onClick={refresh} disabled={loading}>
            {loading ? 'Refreshing...' : 'Refresh'}
          </button>
        </div>

        {error && <p className="error">{error}</p>}
        {banner && (
          <div className="proposal-box" style={{ borderColor: '#86efac', background: '#f0fdf4' }}>
            {banner}
          </div>
        )}

        {supervisorTasks.length === 0 ? (
          <p className="muted" style={{ margin: '12px 0 0' }}>
            All clear — no tasks currently need supervisor attention.
          </p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Order ID</th>
                  <th>Location</th>
                  <th>Priority</th>
                  <th>Attempts</th>
                  <th>Created At</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {supervisorTasks.map((t) => (
                  <tr
                    key={t.task_id}
                    className={t.priority === 'URGENT' ? 'row-urgent' : undefined}
                  >
                    <td className="nowrap">{t.order_id}</td>
                    <td className="nowrap">{t.location}</td>
                    <td>
                      <span
                        className={`badge ${t.priority === 'URGENT' ? 'badge-urgent' : ''}`}
                      >
                        {t.priority}
                      </span>
                    </td>
                    <td>{t.attempts}</td>
                    <td className="nowrap" title={t.created_at}>
                      {formatLocalTime(t.created_at)}
                    </td>
                    <td className="nowrap">
                      <button
                        type="button"
                        className="btn-primary"
                        onClick={() => handleRequeue(t.task_id, t.order_id)}
                      >
                        Requeue
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
