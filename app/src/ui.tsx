import { X, FolderOpen } from "lucide-react";
import { pick } from "./store";
import { useEffect, ReactNode } from "react";
export function Modal({
  title,
  close,
  children,
}: {
  title: string;
  close?: () => void;
  children: ReactNode;
}) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") close?.();
    };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [close]);
  return (
    <div
      className="veil"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close?.();
      }}
    >
      <div className="modal">
        <div className="row">
          <h2 className="grow">{title}</h2>
          {close && (
            <button title="Close" onClick={close}>
              <X />
            </button>
          )}
        </div>
        {children}
      </div>
    </div>
  );
}
export function Select({
  value,
  options,
  set,
  label,
}: {
  value: string;
  options: string[];
  set: (s: string) => void;
  label?: string;
}) {
  return (
    <select
      aria-label={label}
      title={label}
      value={value}
      onChange={(e) => set(e.target.value)}
    >
      {label && <option value="">{label}</option>}
      {options.map((o) => (
        <option key={o}>{o}</option>
      ))}
    </select>
  );
}
export function Browse({
  value,
  set,
  kind = "folder",
}: {
  value: string;
  set: (s: string) => void;
  kind?: string;
}) {
  return (
    <div className="row">
      <input
        readOnly
        className="grow"
        title={value}
        value={value}
        placeholder="Choose a location"
      />
      <button
        title="Browse"
        className="soft"
        onClick={async () => {
          const v = await pick(kind);
          if (v) set(v);
        }}
      >
        <FolderOpen />
      </button>
    </div>
  );
}
export function Range({
  value,
  set,
  min = 0,
  max = 1,
  step = 0.01,
  title,
}: {
  value: number;
  set: (n: number) => void;
  min?: number;
  max?: number;
  step?: number;
  title: string;
}) {
  return (
    <input
      type="range"
      aria-label={title}
      title={title}
      {...{ min, max, value, step }}
      onChange={(e) => set(+e.target.value)}
    />
  );
}
