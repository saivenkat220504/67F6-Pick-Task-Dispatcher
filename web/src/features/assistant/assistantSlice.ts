import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';

import { api, ApiError } from '@/api/client';
import { fetchTasks } from '@/features/tasks/tasksSlice';

export type ProposedAction = {
  action_type: 'NONE' | 'REQUEUE_TASKS';
  target_task_ids?: string[];
};

export type AssistantLog = {
  log_id: number;
  prompt: string;
  proposal_summary: string;
  proposed_action: ProposedAction;
  status: 'PROPOSED' | 'CONFIRMED' | 'CANCELLED';
  created_at: string;
  confirmed_at: string | null;
};

type ConfirmResult = {
  log_id: number;
  status: 'CONFIRMED';
  executed_count: number;
  requeued_task_ids: string[];
  confirmed_at: string;
  message?: string;
};

type AssistantState = {
  logs: AssistantLog[];
  latestProposal: AssistantLog | null;
  confirmMessage: string | null;
  loading: boolean;
  error: string | null;
};

const initialState: AssistantState = {
  logs: [],
  latestProposal: null,
  confirmMessage: null,
  loading: false,
  error: null,
};

export const fetchAssistantLogs = createAsyncThunk<AssistantLog[], void, { rejectValue: string }>(
  'assistant/fetchLogs',
  async (_, { rejectWithValue }) => {
    try {
      return await api.get<AssistantLog[]>('/assistant/logs');
    } catch (e) {
      return rejectWithValue(e instanceof ApiError ? e.code : 'NETWORK_ERROR');
    }
  },
);

export const queryAssistant = createAsyncThunk<AssistantLog, string, { rejectValue: string }>(
  'assistant/query',
  async (prompt, { dispatch, rejectWithValue }) => {
    try {
      const log = await api.post<AssistantLog>('/assistant/query', { prompt });
      dispatch(fetchAssistantLogs());
      return log;
    } catch (e) {
      return rejectWithValue(e instanceof ApiError ? e.code : 'NETWORK_ERROR');
    }
  },
);

export const confirmAssistantLog = createAsyncThunk<ConfirmResult, number, { rejectValue: string }>(
  'assistant/confirm',
  async (logId, { dispatch, rejectWithValue }) => {
    try {
      const res = await api.post<ConfirmResult>(`/assistant/logs/${logId}/confirm`);
      dispatch(fetchTasks());
      dispatch(fetchAssistantLogs());
      return res;
    } catch (e) {
      return rejectWithValue(e instanceof ApiError ? e.code : 'NETWORK_ERROR');
    }
  },
);

const assistantSlice = createSlice({
  name: 'assistant',
  initialState,
  reducers: {},
  extraReducers: (builder) => {
    builder
      .addCase(fetchAssistantLogs.fulfilled, (state, action) => {
        state.logs = action.payload;
      })
      .addCase(queryAssistant.pending, (state) => {
        state.loading = true;
        state.error = null;
        state.confirmMessage = null;
      })
      .addCase(queryAssistant.fulfilled, (state, action) => {
        state.loading = false;
        state.latestProposal = action.payload;
      })
      .addCase(queryAssistant.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload ?? 'Assistant query failed';
      })
      .addCase(confirmAssistantLog.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(confirmAssistantLog.fulfilled, (state, action) => {
        state.loading = false;
        state.confirmMessage = action.payload.message ?? 'Yes, I have completed requeuing.';
        if (state.latestProposal && state.latestProposal.log_id === action.payload.log_id) {
          state.latestProposal = {
            ...state.latestProposal,
            status: 'CONFIRMED',
            confirmed_at: action.payload.confirmed_at,
          };
        }
      })
      .addCase(confirmAssistantLog.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload ?? 'Confirm failed';
      });
  },
});

export default assistantSlice.reducer;
