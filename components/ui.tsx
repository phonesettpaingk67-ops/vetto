"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ZeroAddress } from "ethers";
import { useWallet } from "@/components/WalletProvider";
import {
  ETHERSCAN_BASE,
  RIBBON,
  STAGE_COLOR,
  type Stage,
} from "@/lib/contracts";
import { clock, localTime, nowSec, shortAddr } from "@/lib/format";

/** True for `ms` after `value` changes. Drives one-shot CSS animations. */
function useChanged<T>(value: T, ms = 700): boolean {
  const [changed, setChanged] = useState(false);
  const prev = useRef(value);

  useEffect(() => {
    if (prev.current === value) return;
    prev.current = value;
    setChanged(true);
    const t = setTimeout(() => setChanged(false), ms);
    return () => clearTimeout(t);
  }, [value, ms]);

  return changed;
}

/**
 * A meter fill that animates to its width instead of snapping there.
 * The grow-on-mount is the `growFill` keyframe rather than a JS-driven
 * width, because requestAnimationFrame never fires in a hidden tab and
 * would leave the bar stranded at zero until the tab was focused.
 */
export function Fill({ pct, color }: { pct: number; color: string }) {
  return <div className="fill" style={{ width: `${pct}%`, background: color }} />;
}

/**
 * Any address in the UI. stopPropagation keeps it from triggering an
 * enclosing click target, such as a campaign card.
 */
export function AddressLink({
  addr,
  full = false,
  style,
}: {
  addr?: string | null;
  full?: boolean;
  style?: React.CSSProperties;
}) {
  if (!addr || addr === ZeroAddress) return <span>—</span>;
  return (
    <a
      className="exlink"
      href={`${ETHERSCAN_BASE}/address/${addr}`}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => e.stopPropagation()}
      style={style}
    >
      {full ? addr : shortAddr(addr)}
    </a>
  );
}

export function TxLink({
  hash,
  label,
  style,
}: {
  hash: string;
  label?: string;
  style?: React.CSSProperties;
}) {
  return (
    <a
      className="exlink"
      href={`${ETHERSCAN_BASE}/tx/${hash}`}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => e.stopPropagation()}
      style={style}
    >
      {label ?? `${hash.slice(0, 10)}…`}
    </a>
  );
}

/**
 * The wall-clock time a deadline lands at. Renders nothing until mounted,
 * since the server has no way to know the viewer's timezone.
 */
export function DeadlineAt({ ts }: { ts: number }) {
  const [text, setText] = useState<string | null>(null);

  useEffect(() => {
    setText(ts ? localTime(ts) : null);
  }, [ts]);

  if (!text) return null;
  return (
    <div className="mono" style={{ fontSize: 10, color: "var(--faint)", marginTop: 4 }}>
      AT {text}
    </div>
  );
}

/** Placeholder for a value that is still in flight. */
export function Skeleton({
  w = 60,
  h = 12,
}: {
  w?: number | string;
  h?: number;
}) {
  return (
    <span
      className="skel"
      style={{ width: typeof w === "number" ? `${w}px` : w, height: h }}
      aria-hidden="true"
    />
  );
}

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
        <Fill pct={pct} color={fillColor} />
        {markAt !== undefined && (
          <div
            className={`mark${pct >= markAt ? " hit" : ""}`}
            style={{ left: `${markAt}%`, background: fillColor, color: fillColor }}
          />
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
  onExpire,
}: {
  target: number;
  urgent?: boolean;
  /** Fired once, the moment this countdown reaches zero. */
  onExpire?: () => void;
}) {
  const [left, setLeft] = useState<number | null>(null);

  // held in a ref so a changing callback identity cannot restart the timer
  const expireRef = useRef(onExpire);
  expireRef.current = onExpire;

  useEffect(() => {
    if (!target) {
      setLeft(null);
      return;
    }
    let fired = false;
    const tick = () => {
      const remaining = Math.max(0, target - nowSec());
      setLeft(remaining);
      if (remaining === 0 && !fired) {
        fired = true;
        expireRef.current?.();
      }
    };
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [target]);

  if (left === null) {
    return (
      <div className="cd" style={{ color: urgent ? "var(--amber)" : "var(--ink)" }}>
        —
      </div>
    );
  }

  // the last minute goes amber whether or not the caller called it urgent
  const nearly = left > 0 && left <= 60;
  const text = clock(left);

  return (
    <div
      className="cd"
      style={{ color: urgent || nearly ? "var(--amber)" : "var(--ink)" }}
    >
      {text.slice(0, 6)}
      {/* remounting on each tick replays the flash */}
      <span key={left} className="cd-sec">
        {text.slice(6)}
      </span>
    </div>
  );
}

/**
 * The lifecycle ribbon. Terminal states substitute into the slot they
 * replace, so the lit slot moves forward as the campaign progresses.
 */
export function StageRibbon({ slot, stage }: { slot: Stage; stage: Stage }) {
  const moved = useChanged(slot);

  return (
    <div className="ribbon">
      {RIBBON.map((base, i) => {
        const on = base === slot;
        const name = on ? stage : base;
        const col = STAGE_COLOR[name];
        return (
          <div
            key={base}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 4,
              flex: "1 1 0",
              minWidth: 0,
            }}
          >
            <div
              className={`stage${on ? " on" : ""}${on && moved ? " arrive" : ""}`}
              style={
                on
                  ? { borderColor: col, background: "var(--sel)", color: col }
                  : undefined
              }
            >
              <span className="dot" style={on ? { background: col } : undefined} />
              <span
                className="mono"
                style={{
                  fontSize: 10,
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  color: on ? col : "var(--faint)",
                }}
              >
                {name}
              </span>
            </div>
            {i < RIBBON.length - 1 && (
              <span className="mono" style={{ fontSize: 12, color: "var(--faint)" }}>
                →
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function Toast({
  text,
  error,
  hash,
}: {
  text: string;
  error: boolean;
  hash?: string;
}) {
  return (
    <div className={`toast${error ? " err" : ""}`} style={{ display: "block" }}>
      {text}
      {hash && (
        <>
          {" · "}
          <TxLink hash={hash} label="VIEW TX ↗" />
        </>
      )}
    </div>
  );
}

/**
 * Freshness marker plus a manual refresh, so it is visible that the page is
 * live rather than a snapshot. Ticks on its own clock; the age is derived
 * from the last successful load, not from render time.
 */
export function UpdatedAgo({
  at,
  loading,
  stale,
  onRefresh,
}: {
  at: number | null;
  loading: boolean;
  stale: boolean;
  onRefresh: () => void;
}) {
  const [, bump] = useState(0);

  useEffect(() => {
    const t = setInterval(() => bump((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);

  const label = stale
    ? "RECONNECTING"
    : loading
      ? "UPDATING"
      : at === null
        ? "LOADING"
        : `UPDATED ${Math.max(0, Math.round((Date.now() - at) / 1000))}s AGO`;

  return (
    <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
      <span
        className="mono"
        style={{
          fontSize: 9,
          letterSpacing: "0.12em",
          color: stale ? "var(--amber)" : "var(--faint)",
          whiteSpace: "nowrap",
        }}
      >
        {label}
      </span>
      <button
        className="refreshbtn"
        onClick={onRefresh}
        disabled={loading}
        aria-label="Refresh chain data now"
        title="Refresh now"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M20 11a8 8 0 1 0-.6 4" />
          <path d="M20 4v7h-7" />
        </svg>
      </button>
    </span>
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

/**
 * `reason` is what the button cannot be pressed for. Callers derive it from
 * the same checks that produce `enabled`, so the two cannot drift apart.
 */
export function ActionButton({
  label,
  enabled,
  color,
  reason,
  onClick,
}: {
  label: string;
  enabled: boolean;
  color?: string;
  reason?: string;
  onClick: () => void;
}) {
  return (
    <button
      disabled={!enabled}
      onClick={onClick}
      className="actionbtn"
      style={{
        width: "100%",
        ...(enabled && color ? { borderColor: color, color } : {}),
      }}
    >
      <span>{label}</span>
      {!enabled && reason && <span className="btn-reason">{reason}</span>}
    </button>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty panel">{children}</div>;
}

/**
 * Shown wherever a write action lives, while no wallet is connected.
 * Reading the chain needs nothing; acting on it needs a signer.
 */
export function ConnectHint({ verb = "act" }: { verb?: string }) {
  const { account, connect } = useWallet();
  if (account) return null;

  return (
    <div className="hint" style={{ marginTop: 10 }}>
      Viewing Sepolia read-only.{" "}
      <button type="button" className="linkbtn" onClick={connect}>
        Connect a wallet
      </button>{" "}
      to {verb}.
    </div>
  );
}
