import { Contract, type Interface, type JsonRpcProvider } from "ethers";

/** Multicall3, at the same address on every chain it is deployed to. */
export const MULTICALL3_ADDRESS = "0xcA11bde05977b3631167028862bE2a173976CA11";

const MULTICALL3_ABI = [
  "function aggregate3((address target, bool allowFailure, bytes callData)[] calls) payable returns ((bool success, bytes returnData)[] returnData)",
];

export interface Call {
  target: string;
  iface: Interface;
  fn: string;
  args?: readonly unknown[];
}

/**
 * eth_call runs under a node-side gas ceiling and oversized payloads get
 * refused, so very large batches are split rather than risking a rejection
 * that would look like the endpoint being down.
 */
const MAX_PER_REQUEST = 250;

/**
 * Run many contract reads as a single eth_call.
 *
 * `allowFailure` is on for every call: one reverting read returns null in its
 * slot instead of destroying the whole batch, which matters because a single
 * bad address in the registry would otherwise blank the entire page.
 *
 * Results are positional — index i of the result is index i of `calls`.
 */
export async function multicall(
  provider: JsonRpcProvider,
  calls: Call[],
): Promise<(unknown[] | null)[]> {
  if (calls.length === 0) return [];

  const mc = new Contract(MULTICALL3_ADDRESS, MULTICALL3_ABI, provider);
  const out: (unknown[] | null)[] = [];

  for (let i = 0; i < calls.length; i += MAX_PER_REQUEST) {
    const chunk = calls.slice(i, i + MAX_PER_REQUEST);

    const encoded = chunk.map((c) => ({
      target: c.target,
      allowFailure: true,
      callData: c.iface.encodeFunctionData(c.fn, c.args ?? []),
    }));

    // aggregate3 is declared payable, so it must be forced through eth_call
    const results = (await mc.aggregate3.staticCall(encoded)) as Array<
      [boolean, string]
    >;

    for (let j = 0; j < chunk.length; j++) {
      const r = results[j];
      if (!r || r[0] !== true || r[1] === "0x") {
        out.push(null);
        continue;
      }
      try {
        out.push([...chunk[j].iface.decodeFunctionResult(chunk[j].fn, r[1])]);
      } catch {
        out.push(null);
      }
    }
  }

  return out;
}

/** Positional reader that keeps the decode sites from drowning in casts. */
export function pick<T>(rows: (unknown[] | null)[], i: number, fallback: T): T {
  const row = rows[i];
  return row === null || row === undefined ? fallback : (row[0] as T);
}
