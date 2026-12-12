import { BrowserRouter, NavLink, Navigate, Route, Routes } from 'react-router-dom';

import HealthBadge from '@/features/health/HealthBadge';
import NotesPage from '@/pages/NotesPage';

export default function App() {
  return (
    <BrowserRouter>
      <header className="topbar">
        <strong>App</strong>
        <nav>
          <NavLink to="/example">Example</NavLink>
        </nav>
        <HealthBadge />
      </header>
      <main>
        <Routes>
          <Route path="/" element={<Navigate to="/example" replace />} />
          <Route path="/example" element={<NotesPage />} />
        </Routes>
      </main>
    </BrowserRouter>
  );
}
