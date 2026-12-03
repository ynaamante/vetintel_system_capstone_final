import { useEffect, useState } from 'react';

export function useDemoRequestFeed<T>(path: string, enabled = true) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!enabled) return;

    let pending: AbortController | undefined;
    async function refresh() {
      if (pending || document.hidden) return;

      const controller = new AbortController();
      pending = controller;
      try {
        const token = localStorage.getItem('vetintel_token');
        const response = await fetch(path, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          cache: 'no-store',
          signal: controller.signal,
        });
        if (!response.ok) throw new Error('Failed to load demo requests');
        const result: T = await response.json();
        if (controller.signal.aborted) return;
        setData(result);
        setError(false);
      } catch {
        if (!controller.signal.aborted) setError(true);
      } finally {
        pending = undefined;
      }
    }

    void refresh();
    const timer = window.setInterval(refresh, 15_000);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      pending?.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [path, enabled]);

  return { data, setData, error };
}
