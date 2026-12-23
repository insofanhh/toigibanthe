"use client";
import { useEffect, useRef, useState } from "react";
import { useLoad } from "./app";
import { request, useApp } from "./providers";
import type { RefundEntry, RefundTab } from "@/lib/customer-refund-ui";
import {
  customerRefundGroup,
  mergeCustomerRefunds,
} from "@/lib/customer-refund-ui";
export type RefundPage = {
  enabled: boolean;
  items: RefundEntry[];
  counts: Record<RefundTab, number>;
  tab: RefundTab;
  nextCursor: string | null;
  serverNow: string;
};
type WindowEntry = {
  key: string;
  entries: RefundEntry[];
  nextCursor: string | null;
  initialized: boolean;
  scroll: number;
  restore: boolean;
};
const windows = new Map<string, WindowEntry>();
export const refundOrigins = new Map<string, { id: string; tab: RefundTab }>();
function save(v: WindowEntry) {
  windows.set(v.key, v);
  while (windows.size > 18) windows.delete(windows.keys().next().value!);
  return v;
}
export const refundTabValid = (v: string | null): v is RefundTab =>
  ["active", "confirm", "history"].includes(v || "");
export function useCustomerRefundList(requested: RefundTab | undefined) {
  const { user, revision } = useApp();
  const api = "me/refunds" + (requested ? "?tab=" + requested : "");
  const load = useLoad<RefundPage>(user ? api : null, [revision]);
  const tab = requested || load.data?.tab || "active",
    key = user?.id + ":" + tab;
  const keyRef = useRef(key);
  keyRef.current = key;
  const [entry, setEntry] = useState<WindowEntry | null>(
    () => windows.get(key) || null,
  );
  const [extraError, setExtraError] = useState(""),
    [loadingMore, setLoadingMore] = useState(false);
  const live = useRef(true),
    sync = useRef<AbortController | null>(null),
    more = useRef<AbortController | null>(null),
    moreLock = useRef(false);
  const initial = (): WindowEntry => ({
    key,
    entries: [],
    nextCursor: null,
    initialized: false,
    scroll: 0,
    restore: false,
  });
  const current = entry?.key === key ? entry : windows.get(key) || initial();
  const latest = useRef(current);
  latest.current = current;
  function publish(v: WindowEntry, navigation = false) {
    const saved = windows.get(v.key);
    if (saved && !navigation)
      v = { ...v, scroll: saved.scroll, restore: saved.restore };
    save(v);
    if (live.current && keyRef.current === v.key) {
      latest.current = v;
      setEntry(v);
    }
  }
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      sync.current?.abort();
      more.current?.abort();
    };
  }, []);
  useEffect(() => {
    if (
      !load.data ||
      load.error ||
      load.data.tab !== tab ||
      load.data.enabled === false
    )
      return;
    const controller = new AbortController();
    sync.current?.abort();
    sync.current = controller;
    const head = load.data,
      previous = windows.get(key) || initial();
    void (async () => {
      try {
        const fresh = [...head.items],
          known = new Set(previous.entries.map((v) => v.id));
        // Bridge a burst larger than the head page before retaining older loaded rows.
        let bridge = head.nextCursor;
        while (
          known.size &&
          fresh.length &&
          !fresh.some((v) => known.has(v.id)) &&
          bridge
        ) {
          const page = await request<RefundPage>(
            "me/refunds?" + new URLSearchParams({ tab, cursor: bridge }),
            { signal: controller.signal },
          );
          fresh.push(...page.items);
          bridge = page.nextCursor;
          if (!page.items.length) break;
        }
        const refreshed = new Map(fresh.map((v) => [v.id, v]));
        const ids = previous.entries
          .map((v) => v.id)
          .filter((id) => !refreshed.has(id));
        const missing = new Set<string>();
        for (let i = 0; i < ids.length; i += 200) {
          const chunks = [
            ids.slice(i, i + 100),
            ids.slice(i + 100, i + 200),
          ].filter((v) => v.length);
          const pages = await Promise.all(
            chunks.map((ids) =>
              request<RefundPage>(
                "me/refunds?" +
                  new URLSearchParams({ tab, ids: ids.join(",") }),
                { signal: controller.signal },
              ),
            ),
          );
          pages.forEach((page, index) => {
            const got = new Set(page.items.map((v) => v.id));
            for (const id of chunks[index]) if (!got.has(id)) missing.add(id);
            for (const v of page.items) refreshed.set(v.id, v);
          });
        }
        if (
          controller.signal.aborted ||
          !live.current ||
          keyRef.current !== key
        )
          return;
        const entries = [
          ...new Map(
            [
              ...previous.entries.filter((v) => !missing.has(v.id)),
              ...refreshed.values(),
            ].map((v) => [v.id, v]),
          ).values(),
        ];
        publish({
          ...previous,
          entries,
          nextCursor: previous.initialized
            ? entries.filter((v) => customerRefundGroup(v) === tab).length >=
              head.counts[tab]
              ? null
              : previous.nextCursor || head.nextCursor
            : head.nextCursor,
          initialized: true,
        });
        setExtraError("");
      } catch (e) {
        if (!controller.signal.aborted && live.current) {
          setExtraError((e as Error).message);
          if (!previous.initialized)
            publish({
              ...previous,
              entries: head.items,
              nextCursor: head.nextCursor,
              initialized: true,
            });
        }
      }
    })();
    return () => controller.abort();
  }, [load.data, load.error, key, tab]);
  useEffect(() => {
    const tick = () => {
      if (!document.hidden) load.revalidate();
    };
    const timer = setInterval(tick, 30000);
    window.addEventListener("focus", tick);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", tick);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [load.revalidate]);
  const restored = useRef("");
  useEffect(() => {
    const saved = windows.get(key);
    if (!saved?.restore || restored.current === key || !current.entries.length)
      return;
    let second = 0;
    const frame = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => {
        if (keyRef.current === key) {
          restored.current = key;
          window.scrollTo({ top: saved.scroll, behavior: "instant" });
          publish({ ...latest.current, restore: false }, true);
        }
      });
    });
    return () => {
      cancelAnimationFrame(frame);
      cancelAnimationFrame(second);
    };
  }, [key, current.entries.length]);
  async function loadMore() {
    const value = latest.current;
    if (moreLock.current || !value.nextCursor) return;
    moreLock.current = true;
    setLoadingMore(true);
    setExtraError("");
    sync.current?.abort();
    const controller = new AbortController();
    more.current = controller;
    try {
      const page = await request<RefundPage>(
        "me/refunds?" + new URLSearchParams({ tab, cursor: value.nextCursor }),
        { signal: controller.signal },
      );
      if (!live.current || controller.signal.aborted || keyRef.current !== key)
        return;
      publish({
        ...latest.current,
        entries: [
          ...new Map(
            [...latest.current.entries, ...page.items].map((v) => [v.id, v]),
          ).values(),
        ],
        nextCursor: page.nextCursor,
        initialized: true,
      });
    } catch (e) {
      if (!controller.signal.aborted && live.current)
        setExtraError((e as Error).message);
    } finally {
      moreLock.current = false;
      if (live.current) setLoadingMore(false);
    }
  }
  function remember(id: string) {
    const value = { ...latest.current, scroll: window.scrollY, restore: true };
    publish(value, true);
    if (user) refundOrigins.set(user.id, { id, tab });
  }
  const entries = current.initialized
    ? current.entries
    : load.data?.items || [];
  return {
    ...load,
    tab,
    entries,
    items: mergeCustomerRefunds(entries, tab),
    error: load.error || extraError,
    initialized: current.initialized || !!load.data,
    nextCursor: current.initialized
      ? current.nextCursor
      : load.data?.nextCursor,
    loadingMore,
    loadMore,
    remember,
    retry: () => {
      setExtraError("");
      load.reload();
    },
  };
}
