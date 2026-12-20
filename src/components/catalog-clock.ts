"use client";
import { useEffect } from "react";
import { parseUTC, type Feed } from "@/lib/domain";

// Refresh in place at a sale/slot boundary and after returning from background.
export function useCatalogClock(data: Feed | null, reload: () => void) {
  useEffect(() => {
    if (!data) return;
    const serverNow = parseUTC(data.serverNow).getTime();
    const boundaries = data.dishes
      .flatMap((d) =>
        (d.options || []).flatMap((o) => [
          o.opensAt,
          o.cutoffAt,
          ...o.slots.flatMap((s) => [s.startsAt, s.endsAt]),
        ]),
      )
      .filter((t): t is string => Boolean(t))
      .map((t) => parseUTC(t).getTime())
      .filter((t) => t > serverNow);
    // Midnight changes what "tomorrow" means, even when the catalog is empty.
    const midnight = new Date(serverNow + 7 * 3600000);
    midnight.setUTCHours(24, 0, 0, 0);
    boundaries.push(midnight.getTime() - 7 * 3600000);
    const next = Math.min(...boundaries);
    const timer = setTimeout(
      reload,
      Math.min(2147483647, Math.max(1000, next - serverNow + 150)),
    );
    const check = () => {
      if (document.visibilityState === "visible") reload();
    };
    document.addEventListener("visibilitychange", check);
    // useLoad already polls in the background and refreshes on focus.
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [data, reload]);
}
