import { configureStore } from '@reduxjs/toolkit';

import health from '@/features/health/healthSlice';
import notes from '@/features/notes/notesSlice';

export const store = configureStore({
  reducer: { health, notes },
});

export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;
