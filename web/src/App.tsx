import { BrowserRouter, NavLink, Route, Routes } from 'react-router-dom';

import HealthBadge from '@/features/health/HealthBadge';
import NotesPage from '@/pages/NotesPage';
import SupervisorPage from '@/pages/SupervisorPage';

export default function App() {
  return (
    <BrowserRouter>
      <header className="topbar">
        <strong>Pick Task Dispatcher</strong>
        <nav>
          <NavLink to="/" end>
            Supervisor
          </NavLink>
          <NavLink to="/example">Example</NavLink>
        </nav>
        <HealthBadge />
      </header>
      <main>
        <Routes>
          <Route path="/" element={<SupervisorPage />} />
          <Route path="/example" element={<NotesPage />} />
        </Routes>
      </main>
    </BrowserRouter>
  );
}
