"use client";

import { useEffect, useRef, useState, useCallback } from "react";

type MessageHandler = (data: any) => void;
type ConnectionState = "connecting" | "connected" | "reconnecting" | "disconnected";

export function useWebSocket(url: string) {
  const wsRef = useRef<WebSocket | null>(null);
  const [connectionState, setConnectionState] = useState<ConnectionState>("connecting");
  const handlersRef = useRef<Map<string, MessageHandler>>(new Map());
  const reconnectTimeoutRef = useRef<NodeJS.Timeout>();
  const heartbeatRef = useRef<NodeJS.Timeout>();
  const retriesRef = useRef(0);
  const maxRetries = 50;

  const connect = useCallback(() => {
    if (wsRef.current?.readyState === WebSocket.OPEN) return;

    const ws = new WebSocket(url);

    ws.onopen = () => {
      setConnectionState("connected");
      retriesRef.current = 0;
      // Start heartbeat — ping every 30s to detect stale connections
      clearInterval(heartbeatRef.current);
      heartbeatRef.current = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: "ping" }));
        }
      }, 30000);
    };

    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        if (data.type === "pong") return; // Heartbeat response, ignore
        const handler = handlersRef.current.get(data.type);
        if (handler) handler(data);
      } catch { /* ignore parse errors */ }
    };

    ws.onclose = () => {
      clearInterval(heartbeatRef.current);
      retriesRef.current++;
      if (retriesRef.current >= maxRetries) {
        setConnectionState("disconnected");
        return;
      }
      setConnectionState("reconnecting");
      const delay = Math.min(1000 * Math.pow(2, retriesRef.current - 1), 10000);
      reconnectTimeoutRef.current = setTimeout(connect, delay);
    };

    ws.onerror = () => ws.close();
    wsRef.current = ws;
  }, [url]);

  useEffect(() => {
    connect();
    return () => {
      clearTimeout(reconnectTimeoutRef.current);
      clearInterval(heartbeatRef.current);
      wsRef.current?.close();
    };
  }, [connect]);

  const send = useCallback((type: string, payload?: any) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type, ...payload }));
    }
  }, []);

  const on = useCallback((type: string, handler: MessageHandler) => {
    handlersRef.current.set(type, handler);
  }, []);

  return { isConnected: connectionState === "connected", connectionState, send, on };
}
