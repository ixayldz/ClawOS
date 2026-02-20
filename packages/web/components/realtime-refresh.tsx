"use client";

import { useEffect } from "react";

interface RealtimeRefreshProps {
  wsBaseUrl: string;
  token: string;
}

export function RealtimeRefresh({ wsBaseUrl, token }: RealtimeRefreshProps) {
  useEffect(() => {
    if (!wsBaseUrl || !token) {
      return;
    }

    let socket: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let closedByUnmount = false;
    let lastReloadAt = 0;

    const connect = () => {
      const url = `${wsBaseUrl}/api/v1/admin/stream?token=${encodeURIComponent(token)}`;
      socket = new WebSocket(url);

      socket.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data as string) as {
            event?: string;
            type?: string;
          };

          if (payload.event === "connected" || payload.event === "heartbeat") {
            return;
          }

          if (!payload.type) {
            return;
          }

          const now = Date.now();
          if (now - lastReloadAt < 1500) {
            return;
          }

          lastReloadAt = now;
          window.location.reload();
        } catch {
          // Ignore malformed events.
        }
      };

      socket.onclose = () => {
        if (closedByUnmount) {
          return;
        }

        reconnectTimer = setTimeout(connect, 2000);
      };
    };

    connect();

    return () => {
      closedByUnmount = true;
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
      }
      if (socket) {
        socket.close();
      }
    };
  }, [token, wsBaseUrl]);

  return null;
}
