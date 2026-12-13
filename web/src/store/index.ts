import { configureStore } from '@reduxjs/toolkit';

import assistant from '@/features/assistant/assistantSlice';
import health from '@/features/health/healthSlice';
import notes from '@/features/notes/notesSlice';
import tasks from '@/features/tasks/tasksSlice';

export const store = configureStore({
  reducer: { health, notes, tasks, assistant },
});

export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;
