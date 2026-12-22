"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { AppIcon } from "./app-icon";

type RegisterLoading = (label: string) => () => void;
const LoadingContext = createContext<RegisterLoading | null>(null);

/**
 * One screen overlay survives consecutive auth, chunk and data loading stages.
 * Effect registrations are flushed together so a handoff does not restart it.
 */
export function BrandLoadingProvider({ children }: { children: ReactNode }) {
  const requests = useRef(new Map<symbol, string>());
  const queued = useRef(false);
  const [label, setLabel] = useState<string | null>(null);
  const register = useCallback<RegisterLoading>((text) => {
    const key = Symbol();
    const flush = () => {
      if (queued.current) return;
      queued.current = true;
      queueMicrotask(() => {
        queued.current = false;
        setLabel([...requests.current.values()].at(-1) ?? null);
      });
    };
    requests.current.set(key, text);
    flush();
    return () => {
      requests.current.delete(key);
      flush();
    };
  }, []);

  return (
    <LoadingContext.Provider value={register}>
      {children}
      {label !== null && <LoadingVisual label={label} screen />}
    </LoadingContext.Provider>
  );
}

/**
 * Use screen mode only while the page has no usable content.
 * Section mode keeps navigation and other content available.
 */
export function BrandLoading({
  label = "Đang tải…",
  mode = "screen",
}: {
  label?: string;
  mode?: "screen" | "section";
}) {
  const register = useContext(LoadingContext);
  useEffect(() => {
    if (mode === "screen" && register) return register(label);
  }, [register, label, mode]);

  if (mode === "section") return <LoadingVisual label={label} />;
  return <div className="brand-loading-reserve" aria-hidden="true" />;
}

function LoadingVisual({
  label,
  screen = false,
}: {
  label: string;
  screen?: boolean;
}) {
  const [visible, setVisible] = useState(false);
  const [showLabel, setShowLabel] = useState(false);
  useEffect(() => {
    const reveal = window.setTimeout(() => setVisible(true), 180);
    const explain = window.setTimeout(() => setShowLabel(true), 2500);
    return () => {
      window.clearTimeout(reveal);
      window.clearTimeout(explain);
    };
  }, []);

  const content = (
    <div
      className={screen ? "brand-loading-screen" : "brand-loading-section"}
      role="status"
      aria-live="polite"
      aria-atomic="true"
      data-brand-loading={screen ? "screen" : "section"}
    >
      <span className="brand-loading-sr">{label}</span>
      {visible && (
        <div className="brand-loading-art" aria-hidden="true">
          <AppIcon size={88} />
          {showLabel && <span className="brand-loading-label">{label}</span>}
        </div>
      )}
    </div>
  );

  // Outside page transitions so transforms cannot shift the viewport center.
  return screen ? createPortal(content, document.body) : content;
}
