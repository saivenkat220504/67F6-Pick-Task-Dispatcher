import { useEffect, useState } from 'react';

import { useAppDispatch, useAppSelector } from '@/store/hooks';
import { createNote, fetchNotes } from '@/features/notes/notesSlice';

// Example page (notes).
export default function NotesPage() {
  const dispatch = useAppDispatch();
  const notes = useAppSelector((s) => s.notes);
  const [title, setTitle] = useState('');

  useEffect(() => {
    dispatch(fetchNotes());
  }, [dispatch]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const res = await dispatch(createNote(title));
    if (createNote.fulfilled.match(res)) setTitle('');
  };

  return (
    <section>
      <h2>Example: notes</h2>
      <form onSubmit={submit} className="row">
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title (try: forbidden)" />
        <button type="submit">Add</button>
      </form>
      {notes.error && <p className="error">{notes.error}</p>}
      {notes.loading ? (
        <p className="muted">Loading...</p>
      ) : notes.items.length === 0 ? (
        <p className="muted">No notes yet.</p>
      ) : (
        <table>
          <thead><tr><th>ID</th><th>Title</th><th>Created (UTC)</th></tr></thead>
          <tbody>
            {notes.items.map((n) => (
              <tr key={n.id}><td>{n.id}</td><td>{n.title}</td><td>{n.created_at}</td></tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
