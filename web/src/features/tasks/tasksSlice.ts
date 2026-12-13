import { createAsyncThunk, createSlice, type PayloadAction } from '@reduxjs/toolkit';

import { api, ApiError } from '@/api/client';

export type TaskPriority = 'URGENT' | 'NORMAL';
export type TaskStatus = 'QUEUED' | 'CLAIMED' | 'DONE' | 'NEEDS_SUPERVISOR';

export type Task = {
  task_id: string;
  order_id: string;
  location: string;
  priority: TaskPriority;
  status: TaskStatus;
  attempts: number;
  claimed_by: string | null;
  lease_expires_at: string | null;
  created_at: string;
  available_at: string;
};

type TasksState = {
  items: Task[];
  statusFilter: string;
  workerFilter: string;
  loading: boolean;
  error: string | null;
  scannerTask: Task | null;
  scannerMessage: string | null;
};

const initialState: TasksState = {
  items: [],
  statusFilter: '',
  workerFilter: '',
  loading: false,
  error: null,
  scannerTask: null,
  scannerMessage: null,
};

export const fetchTasks = createAsyncThunk<
  Task[],
  { status?: string; worker_id?: string } | void,
  { rejectValue: string }
>('tasks/fetch', async (params, { rejectWithValue }) => {
  try {
    const qs = new URLSearchParams();
    if (params?.status) qs.set('status', params.status);
    if (params?.worker_id) qs.set('worker_id', params.worker_id);
    const query = qs.toString() ? `?${qs.toString()}` : '';
    return await api.get<Task[]>(`/tasks${query}`);
  } catch (e) {
    return rejectWithValue(e instanceof ApiError ? e.code : 'NETWORK_ERROR');
  }
});

export const createTask = createAsyncThunk<
  Task,
  { order_id: string; location: string; priority: TaskPriority },
  { rejectValue: string }
>('tasks/create', async (payload, { dispatch, rejectWithValue }) => {
  try {
    const task = await api.post<Task>('/tasks', payload);
    dispatch(fetchTasks());
    return task;
  } catch (e) {
    return rejectWithValue(e instanceof ApiError ? e.code : 'NETWORK_ERROR');
  }
});

export const requeueTask = createAsyncThunk<Task, string, { rejectValue: string }>(
  'tasks/requeue',
  async (taskId, { dispatch, rejectWithValue }) => {
    try {
      const task = await api.post<Task>(`/tasks/${taskId}/requeue`);
      dispatch(fetchTasks());
      return task;
    } catch (e) {
      return rejectWithValue(e instanceof ApiError ? e.code : 'NETWORK_ERROR');
    }
  },
);

export const claimTask = createAsyncThunk<Task | null, string, { rejectValue: string }>(
  'tasks/claim',
  async (workerId, { dispatch, rejectWithValue }) => {
    try {
      const res = await fetch('/api/v1/tasks/claim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ worker_id: workerId }),
      });
      if (res.status === 204) {
        dispatch(fetchTasks());
        return null;
      }
      const json = await res.json().catch(() => null);
      if (!res.ok || !json) {
        return rejectWithValue(json?.message ?? 'NETWORK_ERROR');
      }
      dispatch(fetchTasks());
      return json.data as Task;
    } catch {
      return rejectWithValue('NETWORK_ERROR');
    }
  },
);

export const heartbeatTask = createAsyncThunk<
  Task,
  { task_id: string; worker_id: string },
  { rejectValue: string }
>('tasks/heartbeat', async ({ task_id, worker_id }, { dispatch, rejectWithValue }) => {
  try {
    const task = await api.post<Task>(`/tasks/${task_id}/heartbeat`, { worker_id });
    dispatch(fetchTasks());
    return task;
  } catch (e) {
    return rejectWithValue(e instanceof ApiError ? e.code : 'NETWORK_ERROR');
  }
});

export const completeTask = createAsyncThunk<
  Task,
  { task_id: string; worker_id: string },
  { rejectValue: string }
>('tasks/complete', async ({ task_id, worker_id }, { dispatch, rejectWithValue }) => {
  try {
    const task = await api.post<Task>(`/tasks/${task_id}/complete`, { worker_id });
    dispatch(fetchTasks());
    return task;
  } catch (e) {
    return rejectWithValue(e instanceof ApiError ? e.code : 'NETWORK_ERROR');
  }
});

export const failTask = createAsyncThunk<
  Task,
  { task_id: string; worker_id: string; reason?: string },
  { rejectValue: string }
>('tasks/fail', async ({ task_id, worker_id, reason }, { dispatch, rejectWithValue }) => {
  try {
    const task = await api.post<Task>(`/tasks/${task_id}/fail`, {
      worker_id,
      reason: reason?.trim() ? reason.trim() : null,
    });
    dispatch(fetchTasks());
    return task;
  } catch (e) {
    return rejectWithValue(e instanceof ApiError ? e.code : 'NETWORK_ERROR');
  }
});

const tasksSlice = createSlice({
  name: 'tasks',
  initialState,
  reducers: {
    setStatusFilter(state, action: PayloadAction<string>) {
      state.statusFilter = action.payload;
    },
    setWorkerFilter(state, action: PayloadAction<string>) {
      state.workerFilter = action.payload;
    },
    clearTaskError(state) {
      state.error = null;
    },
    clearScannerMessage(state) {
      state.scannerMessage = null;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchTasks.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(fetchTasks.fulfilled, (state, action) => {
        state.loading = false;
        state.items = action.payload;
        if (state.scannerTask) {
          const updated = action.payload.find((t) => t.task_id === state.scannerTask?.task_id);
          if (!updated || updated.status !== 'CLAIMED') {
            state.scannerTask = null;
          } else {
            state.scannerTask = updated;
          }
        }
      })
      .addCase(fetchTasks.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload ?? 'Could not load tasks';
      })
      .addCase(createTask.rejected, (state, action) => {
        state.error = action.payload ?? 'Could not create task';
      })
      .addCase(requeueTask.rejected, (state, action) => {
        state.error = action.payload ?? 'Could not requeue task';
      })
      .addCase(claimTask.pending, (state) => {
        state.scannerMessage = null;
      })
      .addCase(claimTask.fulfilled, (state, action) => {
        state.error = null;
        if (action.payload === null) {
          state.scannerTask = null;
          state.scannerMessage = 'No eligible tasks available';
        } else {
          state.scannerTask = action.payload;
          state.scannerMessage = `Claimed ${action.payload.order_id} (${action.payload.location})`;
        }
      })
      .addCase(claimTask.rejected, (state, action) => {
        state.scannerMessage = `Claim failed: ${action.payload ?? 'UNKNOWN_ERROR'}`;
      })
      .addCase(heartbeatTask.pending, (state) => {
        state.scannerMessage = null;
      })
      .addCase(heartbeatTask.fulfilled, (state, action) => {
        state.scannerTask = action.payload;
        const expiry = action.payload.lease_expires_at
          ? new Date(action.payload.lease_expires_at).toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
            })
          : '—';
        state.scannerMessage = `Heartbeat extended until ${expiry}`;
      })
      .addCase(heartbeatTask.rejected, (state, action) => {
        state.scannerMessage = `Heartbeat failed: ${action.payload ?? 'UNKNOWN_ERROR'}`;
      })
      .addCase(completeTask.pending, (state) => {
        state.scannerMessage = null;
      })
      .addCase(completeTask.fulfilled, (state, action) => {
        state.scannerTask = null;
        state.scannerMessage = `Completed ${action.payload.order_id}`;
      })
      .addCase(completeTask.rejected, (state, action) => {
        state.scannerMessage = `Complete failed: ${action.payload ?? 'UNKNOWN_ERROR'}`;
      })
      .addCase(failTask.pending, (state) => {
        state.scannerMessage = null;
      })
      .addCase(failTask.fulfilled, (state, action) => {
        state.scannerTask = null;
        state.scannerMessage = `Failed ${action.payload.order_id} -> ${action.payload.status} (attempts: ${action.payload.attempts})`;
      })
      .addCase(failTask.rejected, (state, action) => {
        state.scannerMessage = `Fail failed: ${action.payload ?? 'UNKNOWN_ERROR'}`;
      });
  },
});

export const { setStatusFilter, setWorkerFilter, clearTaskError, clearScannerMessage } = tasksSlice.actions;
export default tasksSlice.reducer;
