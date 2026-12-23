"use client";
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useCallback,
  type ReactNode,
} from "react";
import { useApp, post } from "./providers";
import { useLoad } from "./app";
import { AnimatedValue } from "./animated-value";
import {
  activityBadge,
  activityMessage,
  emptyActivity,
  pendingActivityCount,
  type ActivityAlerts,
  type ActivityItem,
  type ActivityKind,
  type ActivitySnapshot,
} from "@/lib/admin-activity-domain";

const path = "admin/activity-alerts";
const kinds = ["orders", "payments"] as const;
type View = {
  snapshot?: ActivitySnapshot;
  error?: string;
  loading?: boolean;
  reload: () => void;
};
type Controller = {
  counts: Record<ActivityKind, number>;
  error: string;
  retry: () => void;
  retryVersion: number;
  view: (snapshot: ActivitySnapshot) => Promise<void>;
};
const Context = createContext<Controller | null>(null);
export const AdminActivityProvider = ({
  value,
  children,
}: {
  value: Controller;
  children: ReactNode;
}) => <Context.Provider value={value}>{children}</Context.Provider>;
export function AdminBadge({ count, label }: { count: number; label: string }) {
  return count > 0 ? (
    <small className="admin-registration-badge" aria-hidden="true">
      <AnimatedValue>{activityBadge(count)}</AnimatedValue>
      <b>{label}</b>
    </small>
  ) : null;
}
export function useAdminActivity(tab: string): Controller {
  const { user, toast, dismissToast } = useApp();
  const enabled = user?.role === "admin";
  const load = useLoad<ActivityAlerts>(enabled ? path : null);
  const latest = useRef(load);
  latest.current = load;
  const identity = user?.id + ":" + user?.role;
  const identityRef = useRef(identity);
  identityRef.current = identity;
  const state = useRef({
    identity,
    done: new Map<string, number>(),
    busy: false,
    failed: "",
  });
  if (state.current.identity !== identity)
    state.current = { identity, done: new Map(), busy: false, failed: "" };
  const [pending, setPending] = useState<{
    identity: string;
    kind: ActivityKind;
    items: ActivityItem[];
  } | null>(null);
  const [readError, setReadError] = useState("");
  const [retryVersion, setRetryVersion] = useState(0);
  const announced = useRef({ identity, orders: 0, payments: 0, loaded: false });
  if (announced.current.identity !== identity)
    announced.current = { identity, orders: 0, payments: 0, loaded: false };
  useEffect(() => {
    if (!enabled) return;
    const data = load.data;
    if (!data) return;
    for (const kind of kinds) {
      const prior = announced.current[kind];
      announced.current[kind] = Math.max(prior, data[kind].version);
      if (announced.current.loaded && data[kind].version > prior) {
        if (tab !== kind && data[kind].count && !document.hidden)
          toast(activityMessage(kind, data[kind].count), {
            key: "admin-activity-" + kind,
            duration: 8000,
          });
        window.dispatchEvent(
          new CustomEvent("tgbd:admin-activity-content", { detail: { kind } }),
        );
      }
    }
    announced.current.loaded = true;
  }, [enabled, identity, load.data, tab, toast]);
  useEffect(() => {
    if (!enabled) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      if (!document.hidden) latest.current.revalidate();
    };
    const event = () => {
      if (!timer)
        timer = setTimeout(() => {
          timer = undefined;
          refresh();
        }, 650);
    };
    // A single request covers both groups. Cache shares any request already in flight.
    const interval = setInterval(() => {
      if (!window.__tgbdAdminSocketConnected) refresh();
    }, 5000);
    window.addEventListener("tgbd:admin-activity", event);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(interval);
      if (timer) clearTimeout(timer);
      window.removeEventListener("tgbd:admin-activity", event);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
      for (const kind of kinds) dismissToast("admin-activity-" + kind);
    };
  }, [enabled, identity, dismissToast]);
  const view = useCallback(
    async (snapshot: ActivitySnapshot) => {
      const current = state.current;
      if (!enabled || current.busy || document.hidden) return;
      const items = snapshot.items.filter(
        (v) => (current.done.get(v.id) || 0) < v.revision,
      );
      if (!items.length) return;
      const signature =
        snapshot.kind +
        items
          .map((v) => v.id + ":" + v.revision)
          .sort()
          .join(",");
      if (signature === current.failed) return;
      current.busy = true;
      setPending({ identity, kind: snapshot.kind, items });
      setReadError("");
      toast(activityMessage(snapshot.kind, items.length), {
        key: "admin-activity-" + snapshot.kind,
        duration: 8000,
      });
      try {
        let result: ActivityAlerts | undefined;
        for (let i = 0; i < items.length; i += 500) {
          if (identityRef.current !== identity) return;
          const batch = items.slice(i, i + 500);
          result = await post(path, {
            kind: snapshot.kind,
            items: batch.map(({ id, revision }) => ({ id, revision })),
          });
          for (const v of batch) current.done.set(v.id, v.revision);
        }
        if (identityRef.current === identity && result) {
          latest.current.setData(result);
          latest.current.revalidate();
        }
      } catch (error) {
        if (identityRef.current === identity) {
          current.failed =
            snapshot.kind +
            items
              .filter((v) => (current.done.get(v.id) || 0) < v.revision)
              .map((v) => v.id + ":" + v.revision)
              .sort()
              .join(",");
          setReadError((error as Error).message);
          latest.current.revalidate();
        }
      } finally {
        current.busy = false;
        if (identityRef.current === identity) {
          setPending(null);
          setRetryVersion((v) => v + 1);
        }
      }
    },
    [enabled, identity, toast],
  );
  const retry = useCallback(() => {
    state.current.failed = "";
    setReadError("");
    latest.current.revalidate();
    window.dispatchEvent(new CustomEvent("tgbd:admin-activity-content"));
    setRetryVersion((v) => v + 1);
  }, []);
  const data = load.data || emptyActivity();
  const counts = { orders: data.orders.count, payments: data.payments.count };
  if (pending?.identity === identity)
    counts[pending.kind] = pendingActivityCount(
      data[pending.kind],
      pending.items,
    );
  return {
    counts,
    error: enabled ? readError || load.error : "",
    retry,
    retryVersion,
    view,
  };
}
// Content carries the versions captured before its server query. Cached content
// cannot acknowledge a later event, even when the badge has already refreshed.
export function AdminActivityViewed({
  snapshot,
  error,
  loading,
  reload,
}: View) {
  const controller = useContext(Context);
  const latest = useRef({ snapshot, error, loading, reload, controller });
  latest.current = { snapshot, error, loading, reload, controller };
  const key = useMemo(
    () =>
      snapshot?.kind +
      ":" +
      snapshot?.items.map((v) => v.id + ":" + v.revision).join(","),
    [snapshot],
  );
  useEffect(() => {
    const read = () => {
      const v = latest.current;
      if (v.snapshot && !v.error && !v.loading && !document.hidden)
        void v.controller?.view(v.snapshot);
    };
    const refresh = (e: Event) => {
      const kind = (e as CustomEvent<{ kind?: ActivityKind }>).detail?.kind;
      if (!document.hidden && (!kind || kind === latest.current.snapshot?.kind))
        latest.current.reload();
    };
    read();
    document.addEventListener("visibilitychange", read);
    window.addEventListener("tgbd:admin-activity-content", refresh);
    return () => {
      document.removeEventListener("visibilitychange", read);
      window.removeEventListener("tgbd:admin-activity-content", refresh);
    };
  }, [key, error, loading, controller?.retryVersion]);
  return null;
}
declare global {
  interface Window {
    __tgbdAdminSocketConnected?: boolean;
  }
}
