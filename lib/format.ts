import { formatEther, Interface } from "ethers";

/** Wei to a trimmed ETH string. Everything from the contract is a BigInt. */
export function eth(wei: bigint | undefined | null): string {
  if (wei === undefined || wei === null) return "0";
  try {
    return Number(formatEther(wei))
      .toFixed(4)
      .replace(/0+$/, "")
      .replace(/\.$/, "");
  } catch {
    return "0";
  }
}

/** Basis points to a percentage string. 10_000 bps = 100%. */
export function bps(value: number): string {
  return (value / 100).toFixed(1);
}

export function shortAddr(a?: string | null): string {
  return a ? `${a.slice(0, 6)}…${a.slice(-4)}` : "—";
}

export function nowSec(): number {
  return Math.floor(Date.now() / 1000);
}

/** Compact relative time for the activity feed. */
export function timeAgo(ts: number): string {
  const d = Math.max(0, nowSec() - ts);
  if (d < 60) return `${d}s ago`;
  if (d < 3600) return `${Math.floor(d / 60)}m ago`;
  if (d < 86_400) return `${Math.floor(d / 3600)}h ago`;
  return `${Math.floor(d / 86_400)}d ago`;
}

/**
 * A deadline as local wall-clock time. Only ever call this after mount —
 * the server's locale and timezone would not match the browser's.
 */
export function localTime(ts: number): string {
  const d = new Date(ts * 1000);
  const sameDay = new Date().toDateString() === d.toDateString();
  return d.toLocaleString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    ...(sameDay ? {} : { month: "short", day: "numeric" }),
  });
}

export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const pad = (v: number) => String(v).padStart(2, "0");
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
}

/**
 * Turn a revert into something readable. Custom errors arrive as a selector,
 * which ethers decodes to the error name when the ABI is known.
 */
/** Pull revert data out of wherever the provider chose to hang it. */
function revertData(err: Record<string, unknown>): string | null {
  const candidates = [
    err?.data,
    (err?.info as { error?: { data?: unknown } })?.error?.data,
    (err?.error as { data?: unknown })?.data,
    ((err?.error as { data?: { data?: unknown } })?.data)?.data,
  ];
  for (const c of candidates) {
    if (typeof c === "string" && c.startsWith("0x") && c.length >= 10) return c;
  }
  return null;
}

/**
 * Turn a revert into something readable. The contracts use custom errors,
 * which arrive as a four-byte selector; ethers decodes it to a name when it
 * recognises the ABI, and when it does not we decode it here rather than
 * showing the caller "unknown custom error".
 */
export function errMsg(e: unknown, abi?: string[]): string {
  const err = e as Record<string, unknown> & {
    reason?: string;
    shortMessage?: string;
    info?: { error?: { message?: string } };
    message?: string;
    revert?: { name?: string };
  };

  // ethers already decoded it
  if (err?.revert?.name) return `REVERTED: ${err.revert.name}`;

  const raw =
    err?.reason ??
    err?.shortMessage ??
    err?.info?.error?.message ??
    err?.message ??
    String(e);

  if (/user rejected|denied/i.test(raw)) return "CANCELLED IN WALLET";

  const named = raw.match(/([A-Z][A-Za-z]+)\(\)/);
  if (named) return `REVERTED: ${named[1]}`;

  // decode the selector ourselves against the ABI of the contract called
  if (abi) {
    const data = revertData(err);
    if (data) {
      try {
        const parsed = new Interface(abi).parseError(data);
        if (parsed) return `REVERTED: ${parsed.name}`;
      } catch {
        /* fall through to the raw message */
      }
    }
  }

  return raw.slice(0, 140).toUpperCase();
}
