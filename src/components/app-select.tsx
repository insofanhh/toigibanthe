"use client";

import {
  Children,
  isValidElement,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type SelectHTMLAttributes,
} from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Search, X } from "lucide-react";

type Option = {
  value: string;
  label: string;
  disabled: boolean;
  group?: string;
};
type Props = Omit<SelectHTMLAttributes<HTMLSelectElement>, "multiple" | "size">;

function plainText(node: ReactNode): string {
  return Children.toArray(node)
    .map((item) =>
      typeof item === "string" || typeof item === "number"
        ? String(item)
        : isValidElement<{ children?: ReactNode }>(item)
          ? plainText(item.props.children)
          : "",
    )
    .join("");
}
function readOptions(
  children: ReactNode,
  disabled = false,
  group?: string,
): Option[] {
  return Children.toArray(children).flatMap((child) => {
    if (
      !isValidElement<{
        value?: unknown;
        label?: string;
        disabled?: boolean;
        children?: ReactNode;
      }>(child)
    )
      return [];
    const p = child.props;
    if (child.type === "option")
      return [
        {
          value: String(p.value ?? plainText(p.children)),
          label: p.label || plainText(p.children),
          disabled: disabled || Boolean(p.disabled),
          group,
        },
      ];
    return readOptions(
      p.children,
      disabled || Boolean(p.disabled),
      child.type === "optgroup" ? p.label : group,
    );
  });
}
const normalize = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase();

/** Shared picker; the native select retains form values, validation and change events. */
export function AppSelect({
  children,
  className = "",
  id,
  value,
  defaultValue,
  disabled,
  onChange,
  onInvalid,
  ...props
}: Props) {
  const generatedId = useId();
  const controlId = id || `select-${generatedId}`;
  const listId = `${controlId}-list`;
  const native = useRef<HTMLSelectElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const typeahead = useRef({ text: "", at: 0 });
  const changed = useRef(false);
  const [internalValue, setInternalValue] = useState(
    String(defaultValue ?? ""),
  );
  const [label, setLabel] = useState(props["aria-label"] || "Chọn tùy chọn");
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(-1);
  const [placement, setPlacement] = useState({
    top: 0,
    left: 0,
    width: 280,
    maxHeight: 400,
  });
  const options = readOptions(children);
  const selectedValue = value !== undefined ? String(value) : internalValue;
  const selected = options.find((o) => o.value === selectedValue) || options[0];
  const searchable = options.length >= 8;
  const visible = options.filter((o) =>
    normalize(o.label + " " + (o.group || "")).includes(
      normalize(query.trim()),
    ),
  );

  useEffect(() => {
    const select = native.current,
      button = trigger.current;
    if (!select || !button) return;
    // Options such as banks load after the control. Honor the saved default
    // when it becomes available, without overwriting a user's later choice.
    if (
      value === undefined &&
      !changed.current &&
      defaultValue !== undefined &&
      options.some((o) => o.value === String(defaultValue)) &&
      select.value !== String(defaultValue)
    ) {
      select.value = String(defaultValue);
    }
    if (value === undefined && select.value !== internalValue)
      setInternalValue(select.value);
    const wrappingLabel = button.closest("label");
    const fieldLabel = wrappingLabel?.querySelector(
      ":scope > span:not(.ui-select)",
    )?.textContent;
    const directLabel = wrappingLabel
      ? [...wrappingLabel.childNodes]
          .filter((n) => n.nodeType === Node.TEXT_NODE)
          .map((n) => n.textContent)
          .join(" ")
          .trim()
      : "";
    const externalLabel = button.labels?.[0]?.textContent;
    const next =
      props["aria-label"] ||
      fieldLabel ||
      directLabel ||
      (!wrappingLabel && externalLabel) ||
      props.title ||
      props.name ||
      "Chọn tùy chọn";
    if (next !== label) setLabel(next);
  });
  useEffect(() => {
    const form = native.current?.form;
    const reset = () =>
      queueMicrotask(() => {
        changed.current = false;
        if (native.current) setInternalValue(native.current.value);
        setOpen(false);
      });
    form?.addEventListener("reset", reset);
    return () => form?.removeEventListener("reset", reset);
  }, []);

  function show() {
    if (!native.current || native.current.matches(":disabled")) return;
    setQuery("");
    setActive(
      Math.max(
        0,
        options.findIndex((o) => o.value === selectedValue && !o.disabled),
      ),
    );
    setOpen(true);
  }
  useEffect(() => {
    if (!open || !dialog.current || !trigger.current) return;
    const element = dialog.current;
    const button = trigger.current;
    const scrollY = window.scrollY;
    const previous = {
      position: document.body.style.position,
      top: document.body.style.top,
      width: document.body.style.width,
    };
    const position = () => {
      const r = button.getBoundingClientRect();
      const viewport = window.visualViewport;
      const height = viewport?.height || innerHeight;
      const offset = viewport?.offsetTop || 0;
      if (window.matchMedia("(max-width: 600px)").matches) {
        setPlacement({
          top: 0,
          left: 0,
          width: innerWidth,
          maxHeight: Math.min(560, height * 0.72),
        });
        return;
      }
      const width = Math.min(Math.max(r.width, 260), innerWidth - 24);
      const desired = Math.min(400, height - 32);
      const below = height + offset - r.bottom - 12;
      const above = r.top - offset - 12;
      const useBelow = below >= Math.min(260, desired) || below >= above;
      const maxHeight = Math.max(
        140,
        Math.min(desired, useBelow ? below : above),
      );
      setPlacement({
        left: Math.max(12, Math.min(r.left, innerWidth - width - 12)),
        top: useBelow
          ? r.bottom + 6
          : Math.max(offset + 12, r.top - maxHeight - 6),
        width,
        maxHeight,
      });
    };
    position();
    document.body.style.position = "fixed";
    document.body.style.top = `-${scrollY}px`;
    document.body.style.width = "100%";
    element.showModal();
    // Prevent the mobile keyboard opening before a user taps the optional search.
    list.current?.focus({ preventScroll: true });
    window.addEventListener("resize", position);
    window.visualViewport?.addEventListener("resize", position);
    return () => {
      window.removeEventListener("resize", position);
      window.visualViewport?.removeEventListener("resize", position);
      element.close();
      Object.assign(document.body.style, previous);
      window.scrollTo({ top: scrollY, behavior: "instant" });
      if (button.isConnected) button.focus({ preventScroll: true });
    };
  }, [open]);
  useEffect(() => {
    if (!open || !list.current) return;
    const option = document.getElementById(`${listId}-${active}`);
    if (!option) return;
    const bounds = list.current.getBoundingClientRect();
    const row = option.getBoundingClientRect();
    if (row.top < bounds.top) list.current.scrollTop -= bounds.top - row.top;
    else if (row.bottom > bounds.bottom)
      list.current.scrollTop += row.bottom - bounds.bottom;
  }, [active, open, listId]);
  useEffect(() => {
    if (open && native.current?.matches(":disabled")) setOpen(false);
  });

  function choose(option: Option) {
    const select = native.current;
    if (!select || option.disabled || select.matches(":disabled")) return;
    changed.current = true;
    if (select.value !== option.value) {
      // Dispatch through the real select, preserving existing handlers and FormData.
      Object.getOwnPropertyDescriptor(
        HTMLSelectElement.prototype,
        "value",
      )!.set!.call(select, option.value);
      select.dispatchEvent(new Event("change", { bubbles: true }));
    }
    setOpen(false);
  }
  function navigate(event: KeyboardEvent) {
    if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
      event.preventDefault();
      const available = visible.flatMap((o, i) => (o.disabled ? [] : [i]));
      const index = available.indexOf(active);
      const next =
        event.key === "Home"
          ? available[0]
          : event.key === "End"
            ? available.at(-1)
            : event.key === "ArrowDown"
              ? available[(index + 1) % available.length]
              : available[(index <= 0 ? available.length : index) - 1];
      setActive(next ?? -1);
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (visible[active]) choose(visible[active]);
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
    } else if (event.key === "Tab") {
      // Desktop users can leave a simple picker with Tab; searchable sheets use the dialog focus trap.
      if (!searchable) {
        event.preventDefault();
        setOpen(false);
      }
    } else if (
      event.key.length === 1 &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey
    ) {
      const now = Date.now();
      typeahead.current.text =
        now - typeahead.current.at > 650
          ? event.key
          : typeahead.current.text + event.key;
      typeahead.current.at = now;
      const index = visible.findIndex(
        (o) =>
          !o.disabled &&
          normalize(o.label).startsWith(normalize(typeahead.current.text)),
      );
      if (index >= 0) setActive(index);
    }
  }

  return (
    <span
      className={`ui-select ${className}`}
      data-disabled={disabled || undefined}
    >
      <select
        {...props}
        id={`${controlId}-native`}
        ref={native}
        value={value}
        defaultValue={defaultValue}
        disabled={disabled}
        className="ui-select-native"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => {
          changed.current = true;
          setInternalValue(event.target.value);
          onChange?.(event);
        }}
        onInvalid={(event) => {
          event.preventDefault();
          onInvalid?.(event);
          show();
          trigger.current?.focus({ preventScroll: true });
        }}
      >
        {children}
      </select>
      <button
        ref={trigger}
        id={controlId}
        type="button"
        className="ui-select-trigger"
        role="combobox"
        disabled={disabled}
        aria-label={label}
        aria-labelledby={props["aria-labelledby"]}
        aria-describedby={props["aria-describedby"]}
        aria-required={props.required}
        aria-invalid={props["aria-invalid"]}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={open ? listId : undefined}
        onClick={(event) => {
          event.preventDefault();
          show();
        }}
        onKeyDown={(event) => {
          if (["ArrowDown", "ArrowUp", "Enter", " "].includes(event.key)) {
            event.preventDefault();
            show();
          }
        }}
      >
        <span>{selected?.label || "Chọn tùy chọn"}</span>
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      {open &&
        createPortal(
          <dialog
            ref={dialog}
            className="ui-select-dialog"
            aria-labelledby={`${controlId}-title`}
            style={{
              left: placement.left,
              top: placement.top,
              width: placement.width,
              maxHeight: placement.maxHeight,
            }}
            onCancel={(event) => {
              event.preventDefault();
              event.stopPropagation();
              setOpen(false);
            }}
            onClose={() => setOpen(false)}
            onClick={(event) => {
              if (event.target === event.currentTarget) {
                const r = event.currentTarget.getBoundingClientRect();
                if (
                  event.clientX < r.left ||
                  event.clientX > r.right ||
                  event.clientY < r.top ||
                  event.clientY > r.bottom
                )
                  setOpen(false);
              }
            }}
          >
            <div className="ui-select-heading">
              <h2 id={`${controlId}-title`}>{label}</h2>
              <button
                type="button"
                className="ui-select-close"
                aria-label="Đóng danh sách"
                onClick={() => setOpen(false)}
              >
                <X size={18} />
              </button>
            </div>
            {searchable && (
              <div className="ui-select-search">
                <Search size={16} aria-hidden="true" />
                <input
                  ref={search}
                  type="search"
                  placeholder="Tìm trong danh sách"
                  aria-label={`Tìm ${label.toLowerCase()}`}
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setActive(-1);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                      navigate(e);
                      list.current?.focus();
                    }
                  }}
                />
              </div>
            )}
            <div
              ref={list}
              id={listId}
              className="ui-select-options"
              role="listbox"
              tabIndex={0}
              aria-label={label}
              aria-activedescendant={
                visible[active] ? `${listId}-${active}` : undefined
              }
              onKeyDown={navigate}
            >
              {visible.map((option, index) => (
                <button
                  key={option.value + index}
                  id={`${listId}-${index}`}
                  type="button"
                  role="option"
                  tabIndex={-1}
                  aria-selected={option.value === selectedValue}
                  disabled={option.disabled}
                  className="ui-select-option"
                  data-active={index === active || undefined}
                  onMouseMove={() => {
                    if (!option.disabled && active !== index) setActive(index);
                  }}
                  onClick={() => choose(option)}
                >
                  <span>
                    {option.group && <small>{option.group}</small>}
                    {option.label}
                  </span>
                  {option.value === selectedValue && (
                    <Check size={16} aria-hidden="true" />
                  )}
                </button>
              ))}
              {!visible.length && (
                <p className="ui-select-empty" role="status">
                  Không tìm thấy kết quả.
                </p>
              )}
            </div>
          </dialog>,
          document.body,
        )}
    </span>
  );
}
