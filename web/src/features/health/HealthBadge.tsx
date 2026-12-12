import { useEffect } from 'react';

import { useAppDispatch, useAppSelector } from '@/store/hooks';
import { fetchHealth } from './healthSlice';

export default function HealthBadge() {
  const dispatch = useAppDispatch();
  const health = useAppSelector((s) => s.health);

  useEffect(() => {
    dispatch(fetchHealth());
  }, [dispatch]);

  const label = health.state === 'ok' ? 'API up' : health.state === 'down' ? 'API down' : 'Checking API...';
  return <span className={`badge badge-${health.state}`}>{label}</span>;
}
