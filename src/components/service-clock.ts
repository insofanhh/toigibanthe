"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { serviceDate } from "@/lib/domain";

/** One server-synchronized clock for the entire app, unaffected by device timezone. */
export function useServiceClock() {
  const [today, setToday] = useState(() => serviceDate());
  const baseline = useRef<{ server: number; monotonic: number } | null>(null);
  const now = useCallback(
    () =>
      baseline.current
        ? baseline.current.server +
          performance.now() -
          baseline.current.monotonic
        : Date.now(),
    [],
  );
  useEffect(() => {
    let stopped = false,
      busy = false;
    let boundary: ReturnType<typeof setTimeout> | undefined;
    const controller = new AbortController();
    const schedule = () => {
      if (stopped) return;
      const current = now();
      setToday(serviceDate(new Date(current)));
      const midnight = new Date(current + 7 * 3600000);
      midnight.setUTCHours(24, 0, 0, 0);
      clearTimeout(boundary);
      boundary = setTimeout(
        schedule,
        Math.max(50, midnight.getTime() - 7 * 3600000 - current + 50),
      );
    };
    const sync = async () => {
      if (busy || document.visibilityState === "hidden") return;
      busy = true;
      try {
        const r = await fetch("/api/clock", {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!r.ok) return;
        const data = await r.json(),
          server = Date.parse(data.serverNow);
        if (!stopped && Number.isFinite(server)) {
          baseline.current = { server, monotonic: performance.now() };
          schedule();
        }
      } catch {
        /* Keep the last server clock while disconnected; checkout validates again. */
      } finally {
        busy = false;
      }
    };
    schedule();
    void sync();
    const interval = setInterval(() => void sync(), 60000);
    const focus = () => {
      schedule();
      void sync();
    };
    window.addEventListener("focus", focus);
    document.addEventListener("visibilitychange", focus);
    return () => {
      stopped = true;
      controller.abort();
      clearTimeout(boundary);
      clearInterval(interval);
      window.removeEventListener("focus", focus);
      document.removeEventListener("visibilitychange", focus);
    };
  }, [now]);
  return { today, now };
}
