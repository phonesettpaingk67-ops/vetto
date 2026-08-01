import { formatEther } from "ethers";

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

export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const pad = (v: number) => String(v).padStart(2, "0");
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
}

/**
 * Turn a revert into something readable. Custom errors arrive as a selector,
 * which ethers decodes to the error name when the ABI is known.
 */
export function errMsg(e: unknown): string {
  const err = e as {
    reason?: string;
    shortMessage?: string;
    info?: { error?: { message?: string } };
    message?: string;
  };
  const raw =
    err?.reason ??
    err?.shortMessage ??
    err?.info?.error?.message ??
    err?.message ??
    String(e);

  const named = raw.match(/([A-Z][A-Za-z]+)\(\)/);
  if (named) return `REVERTED: ${named[1]}`;
  if (/user rejected|denied/i.test(raw)) return "CANCELLED IN WALLET";
  return raw.slice(0, 140).toUpperCase();
}
