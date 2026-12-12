import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';

import { api } from '@/api/client';

type Health = { status: string; canary: string };
type State = { value: Health | null; state: 'idle' | 'loading' | 'ok' | 'down' };

export const fetchHealth = createAsyncThunk('health/fetch', () => api.get<Health>('/healthz'));

const slice = createSlice({
  name: 'health',
  initialState: { value: null, state: 'idle' } as State,
  reducers: {},
  extraReducers: (b) => {
    b.addCase(fetchHealth.pending, (s) => { s.state = 'loading'; })
      .addCase(fetchHealth.fulfilled, (s, a) => { s.state = 'ok'; s.value = a.payload; })
      .addCase(fetchHealth.rejected, (s) => { s.state = 'down'; s.value = null; });
  },
});

export default slice.reducer;
