import { useEffect, useState } from 'react';
import { apiBase, getSession } from '../features/auth/auth-api';
import { throttledCallback } from './throttled-callback';

export function useReplayStream(enabled: boolean, onSessionExpired: () => void) {
  const [revision, setRevision] = useState(0);
  const [status, setStatus] = useState<'connecting' | 'connected' | 'disconnected'>('connecting');

  useEffect(() => {
    if (!enabled) return;

    setStatus('connecting');
    let closed = false;
    let source: EventSource | undefined;
    let watchdog: ReturnType<typeof setTimeout> | undefined;
    let reconnect: ReturnType<typeof setTimeout> | undefined;
    const refresh = throttledCallback(() => setRevision((value) => value + 1), 5000);

    function clearTimers() {
      if (watchdog !== undefined) clearTimeout(watchdog);
      if (reconnect !== undefined) clearTimeout(reconnect);
      watchdog = undefined;
      reconnect = undefined;
    }

    function offline() {
      clearTimers();
      source?.close();
      source = undefined;
      setStatus('disconnected');
    }

    function connect() {
      if (closed || !navigator.onLine || source) return;
      const connection = new EventSource(`${apiBase}/reproducao/eventos`, { withCredentials: true });
      source = connection;

      function armWatchdog() {
        if (closed || source !== connection) return;
        if (watchdog !== undefined) clearTimeout(watchdog);
        watchdog = setTimeout(() => {
          if (closed || source !== connection) return;
          connection.close();
          source = undefined;
          setStatus('disconnected');
          reconnect = setTimeout(connect, 3000);
        }, 10000);
      }

      connection.onopen = () => {
        if (closed || source !== connection) return;
        setStatus('connected');
        armWatchdog();
      };
      connection.addEventListener('atualizacao', () => {
        if (closed || source !== connection) return;
        armWatchdog();
        refresh.schedule();
      });
      connection.addEventListener('heartbeat', armWatchdog);
      connection.addEventListener('sessao-expirada', () => {
        if (closed || source !== connection) return;
        clearTimers();
        connection.close();
        source = undefined;
        onSessionExpired();
      });
      connection.addEventListener('indisponivel', () => {
        if (!closed && source === connection) setStatus('disconnected');
      });
      connection.onerror = () => {
        if (closed || source !== connection) return;
        if (watchdog !== undefined) clearTimeout(watchdog);
        watchdog = undefined;
        setStatus('disconnected');
        void getSession().then((user) => {
          if (closed || source !== connection) return;
          if (user) return;
          connection.close();
          source = undefined;
          onSessionExpired();
        }).catch(() => {
          if (!closed && source === connection && connection.readyState !== EventSource.OPEN) {
            setStatus('disconnected');
          }
        });
      };
    }

    window.addEventListener('offline', offline);
    window.addEventListener('online', connect);
    if (navigator.onLine) connect();
    else setStatus('disconnected');

    return () => {
      closed = true;
      clearTimers();
      refresh.cancel();
      source?.close();
      window.removeEventListener('offline', offline);
      window.removeEventListener('online', connect);
    };
  }, [enabled, onSessionExpired]);

  return { revision, status };
}
