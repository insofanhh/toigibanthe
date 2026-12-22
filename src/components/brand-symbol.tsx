"use client";

import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { ChefHat } from "lucide-react";
import { AppIcon } from "./app-icon";
export { AppIcon } from "./app-icon";

const sessionKey = "tgbd-brand-icon";
const delay = 4000;
type BrandState = { main: boolean; animate: boolean };
const BrandContext = createContext<BrandState>({
  main: false,
  animate: false,
});

/** Starts once at app entry, even when the home header is not mounted. */
export function BrandSessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<BrandState>({
    main: false,
    animate: false,
  });
  useEffect(() => {
    let startedAt = Date.now();
    let complete = false;
    try {
      const saved = window.sessionStorage.getItem(sessionKey);
      complete = saved === "done";
      if (saved && !complete && Number.isFinite(Number(saved)))
        startedAt = Number(saved);
      else if (!complete)
        window.sessionStorage.setItem(sessionKey, String(startedAt));
    } catch {
      // The root provider keeps the state during navigation if storage is blocked.
    }
    const remaining = Math.max(0, delay - (Date.now() - startedAt));
    if (complete || remaining === 0) {
      setState({ main: true, animate: false });
      try {
        window.sessionStorage.setItem(sessionKey, "done");
      } catch {}
      return;
    }
    setState({ main: false, animate: false });
    const timer = window.setTimeout(() => {
      setState({ main: true, animate: true });
      try {
        window.sessionStorage.setItem(sessionKey, "done");
      } catch {}
    }, remaining);
    return () => window.clearTimeout(timer);
  }, []);
  return (
    <BrandContext.Provider value={state}>{children}</BrandContext.Provider>
  );
}

export function BrandSymbol() {
  const { main, animate } = useContext(BrandContext);
  return (
    <span
      className={`brand-symbol${main ? " is-main" : ""}${animate ? " is-changing" : ""}`}
      aria-hidden="true"
    >
      <span className="brand-symbol-layer brand-symbol-intro">
        <ChefHat size={23} strokeWidth={1.6} />
      </span>
      <span className="brand-symbol-layer brand-symbol-main">
        <AppIcon />
      </span>
    </span>
  );
}
