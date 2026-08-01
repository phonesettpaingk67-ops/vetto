"use client";

import { useEffect, useState, type ReactNode } from "react";
import { STAGE_COLOR, type Stage } from "@/lib/contracts";
import { clock, nowSec } from "@/lib/format";

export function Pill({ stage }: { stage: Stage }) {
  const c = STAGE_COLOR[stage] ?? "var(--dim)";
  return (
    <span className="pill" style={{ borderColor: c, color: c }}>
      {stage}
    </span>
  );
}

export function Panel({
  children,
  pad = true,
  className = "",
  style,
}: {
  children: ReactNode;
  pad?: boolean;
  className?: string;
  style?: React.CSSProperties;
}) {
  return (
    <div className={`panel ${pad ? "pad" : ""} ${className}`} style={style}>
      {children}
    </div>
  );
}

export function KeyRow({
  label,
  value,
  color,
  last = false,
}: {
  label: string;
  value: ReactNode;
  color?: string;
  last?: boolean;
}) {
  return (
    <div className="k" style={last ? { border: "none" } : undefined}>
      <span>{label}</span>
      <span style={color ? { color } : undefined}>{value}</span>
    </div>
  );
}

export function Meter({
  label,
  labelColor,
  value,
  target,
  fillColor,
  markAt,
  caption,
}: {
  label: string;
  labelColor?: string;
  value: string;
  target?: string;
  fillColor: string;
  markAt?: number;
  caption: string;
}) {
  const pct = Math.min(100, Number(value));
  return (
    <div style={{ background: "var(--panel)", padding: "13px 15px" }}>
      <div className="row" style={{ marginBottom: 9 }}>
        <span className="lbl" style={labelColor ? { color: labelColor } : undefined}>
          {label}
        </span>
        <span className="mono" style={{ fontSize: 11, color: fillColor }}>
          {target}
        </span>
      </div>
      <div className="track" style={{ marginBottom: 9 }}>
        <div className="fill" style={{ width: `${pct}%`, background: fillColor }} />
        {markAt !== undefined && (
          <div className="mark" style={{ left: `${markAt}%`, background: fillColor }} />
        )}
      </div>
      <div className="mono" style={{ fontSize: 11, color: "var(--dim)" }}>
        {caption}
      </div>
    </div>
  );
}

/**
 * Ticks client-side only. Rendering the countdown on the server would produce
 * a different value than the first client render and trip a hydration warning.
 */
export function Countdown({
  target,
  urgent,
}: {
  target: number;
  urgent?: boolean;
}) {
  const [text, setText] = useState<string | null>(null);

  useEffect(() => {
    if (!target) {
      setText("—");
      return;
    }
    const tick = () => setText(clock(target - nowSec()));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [target]);

  return (
    <div className="cd" style={{ color: urgent ? "var(--amber)" : "var(--ink)" }}>
      {text ?? "—"}
    </div>
  );
}

export function Toast({ text, error }: { text: string; error: boolean }) {
  return (
    <div className={`toast${error ? " err" : ""}`} style={{ display: "block" }}>
      {text}
    </div>
  );
}

export function ThemeToggle() {
  const [dark, setDark] = useState(true);

  useEffect(() => {
    document.body.dataset.theme = dark ? "dark" : "light";
  }, [dark]);

  return (
    <button
      className="tsw"
      role="switch"
      aria-checked={!dark}
      aria-label="Switch between dark and light theme"
      onClick={() => setDark((d) => !d)}
    >
      <span className="tsw-knob">
        <svg className="tsw-moon" viewBox="0 0 24 24">
          <path d="M20 14a8 8 0 0 1-10-10 8 8 0 1 0 10 10z" />
        </svg>
        <svg className="tsw-sun" viewBox="0 0 24 24">
          <circle cx="12" cy="12" r="4.2" />
          <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.2 5.2l1.4 1.4M17.4 17.4l1.4 1.4M18.8 5.2l-1.4 1.4M6.6 17.4l-1.4 1.4" />
        </svg>
      </span>
    </button>
  );
}

export function ActionButton({
  label,
  enabled,
  color,
  onClick,
}: {
  label: string;
  enabled: boolean;
  color?: string;
  onClick: () => void;
}) {
  return (
    <button
      disabled={!enabled}
      onClick={onClick}
      style={{
        width: "100%",
        ...(enabled && color ? { borderColor: color, color } : {}),
      }}
    >
      {label}
    </button>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty panel">{children}</div>;
}
