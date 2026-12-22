"use client";
import { useEffect, useRef, useState } from "react";
import { post } from "./providers";
import { RefreshTask } from "@/lib/refresh-task";
import type { CartLine } from "@/lib/cart";

export function useCartAvailability(
  cart: CartLine[],
  identity: string | undefined,
  revision: number,
) {
  const key = JSON.stringify(
    cart.map((l) => ({
      menuId: l.dish.menuId,
      ids: l.toppings?.map((t) => t.id) || [],
    })),
  );
  const [result, setResult] = useState({
    key: "",
    ids: [] as string[],
    off: [] as { menuId: string; ids: string[] }[],
    checking: true,
    error: "",
    version: 0,
  });
  const [retry, setRetry] = useState(0);
  const sequence = useRef(0);
  useEffect(() => {
    let active = true;
    const selections: { menuId: string; ids: string[] }[] = JSON.parse(key);
    const task = new RefreshTask(async () => {
      if (!active || document.visibilityState === "hidden") return;
      const version = ++sequence.current;
      setResult((old) => ({ ...old, checking: true, error: "", version }));
      try {
        const unavailable: string[] = [];
        const off: { menuId: string; ids: string[] }[] = [];
        for (let i = 0; i < selections.length; i += 100) {
          const batch = selections.slice(i, i + 100);
          const value = await post("cart/availability", {
            menuIds: [...new Set(batch.map((s) => s.menuId))],
            selections: batch.filter((s) => s.ids.length),
          });
          unavailable.push(...value.unavailableMenuIds);
          off.push(...(value.unavailableToppings || []));
        }
        if (active)
          setResult({
            key,
            ids: unavailable,
            off,
            checking: false,
            error: "",
            version,
          });
      } catch {
        if (active)
          setResult((old) => ({
            ...old,
            checking: false,
            error: "Chưa kiểm tra được món trong giỏ. Vui lòng thử lại.",
            version,
          }));
      }
    });
    const update = () => {
      if (active) void task.run(true);
    };
    update();
    window.addEventListener("focus", update);
    window.addEventListener("tgbd:catalog-changed", update);
    document.addEventListener("visibilitychange", update);
    const timer = selections.length ? setInterval(update, 30000) : null;
    return () => {
      active = false;
      if (timer) clearInterval(timer);
      window.removeEventListener("focus", update);
      window.removeEventListener("tgbd:catalog-changed", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, [key, identity, revision, retry]);
  return {
    unavailableMenuIds: result.ids,
    missing: (line: CartLine) =>
      line.toppings?.filter((t) =>
        result.off.some(
          (s) => s.menuId === line.dish.menuId && s.ids.includes(t.id),
        ),
      ) || [],
    checking: result.checking || result.key !== key,
    error: result.error,
    version: result.version,
    retry: () => setRetry((n) => n + 1),
  };
}
