import { BrowserRouter, NavLink, Route, Routes } from 'react-router-dom';

import HealthBadge from '@/features/health/HealthBadge';
import AssistantPage from '@/pages/AssistantPage';
import DashboardPage from '@/pages/DashboardPage';
import ScannersPage from '@/pages/ScannersPage';
import SupervisorQueuePage from '@/pages/SupervisorQueuePage';
import TestingPage from '@/pages/TestingPage';
import { useAppSelector } from '@/store/hooks';

export default function App() {
  const supervisorCount = useAppSelector(
    (s) => s.tasks.items.filter((t) => t.status === 'NEEDS_SUPERVISOR').length,
  );

  return (
    <BrowserRouter>
      <header className="topbar">
        <strong>Pick Task Dispatcher</strong>
        <nav>
          <NavLink to="/" end>
            Dashboard
          </NavLink>
          <NavLink to="/scanners">Scanners</NavLink>
          <NavLink to="/supervisor">
            Supervisor
            {supervisorCount > 0 && (
              <span className="badge badge-down" style={{ marginLeft: '6px' }}>
                {supervisorCount}
              </span>
            )}
          </NavLink>
          <NavLink to="/assistant">Shift Assistant</NavLink>
          <NavLink to="/testing">Testing</NavLink>
        </nav>
        <HealthBadge />
      </header>
      <main>
        <Routes>
          <Route path="/" element={<DashboardPage />} />
          <Route path="/scanners" element={<ScannersPage />} />
          <Route path="/supervisor" element={<SupervisorQueuePage />} />
          <Route path="/assistant" element={<AssistantPage />} />
          <Route path="/testing" element={<TestingPage />} />
        </Routes>
      </main>
    </BrowserRouter>
  );
}
