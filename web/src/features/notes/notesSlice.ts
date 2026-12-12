/** Example feature (notes). */
import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';

import { api, ApiError } from '@/api/client';

export type Note = { id: number; title: string; created_at: string };
type State = { items: Note[]; loading: boolean; error: string | null };

export const fetchNotes = createAsyncThunk('notes/fetch', () => api.get<Note[]>('/example/notes'));

export const createNote = createAsyncThunk<Note, string, { rejectValue: string }>(
  'notes/create',
  async (title, { rejectWithValue }) => {
    try {
      return await api.post<Note>('/example/notes', { title });
    } catch (e) {
      return rejectWithValue(e instanceof ApiError ? e.code : 'UNKNOWN_ERROR');
    }
  },
);

const slice = createSlice({
  name: 'notes',
  initialState: { items: [], loading: false, error: null } as State,
  reducers: {},
  extraReducers: (b) => {
    b.addCase(fetchNotes.pending, (s) => { s.loading = true; s.error = null; })
      .addCase(fetchNotes.fulfilled, (s, a) => { s.loading = false; s.items = a.payload; })
      .addCase(fetchNotes.rejected, (s) => { s.loading = false; s.error = 'Could not load notes'; })
      .addCase(createNote.fulfilled, (s, a) => { s.items.push(a.payload); s.error = null; })
      .addCase(createNote.rejected, (s, a) => { s.error = a.payload ?? 'Could not save'; });
  },
});

export default slice.reducer;
