import { JsonRpcProvider } from "ethers";
import { READ_RPCS, SEPOLIA_CHAIN_ID } from "@/lib/contracts";

/**
 * Requests per JSON-RPC batch. ethers groups everything issued in one tick,
 * which is what turns a refresh into a handful of HTTP requests rather than
 * one per eth_call. Kept modest because oversized batches get rate-limited.
 */
const BATCH_SIZE = 12;

let pool: JsonRpcProvider[] | null = null;
let active = 0;

/** Built lazily so nothing is constructed during SSR. */
function all(): JsonRpcProvider[] {
  pool ??= READ_RPCS.map(
    (url) =>
      new JsonRpcProvider(url, SEPOLIA_CHAIN_ID, {
        staticNetwork: true,
        batchMaxCount: BATCH_SIZE,
        batchStallTime: 20,
      }),
  );
  return pool;
}

/** Which endpoint is currently serving reads. */
export function activeRpc(): string {
  return READ_RPCS[active];
}

/**
 * Run `fn` against the active endpoint, rotating through the rest on failure.
 * Rate limiting and transport errors look the same here — both mean "ask
 * somebody else" — so the caller only sees an error once every endpoint has
 * refused. Success is sticky: whichever host answered stays active.
 */
export async function withRpc<T>(
  fn: (provider: JsonRpcProvider) => Promise<T>,
): Promise<T> {
  const providers = all();
  let lastErr: unknown;

  for (let i = 0; i < providers.length; i++) {
    const idx = (active + i) % providers.length;
    try {
      const out = await fn(providers[idx]);
      active = idx;
      return out;
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr;
}
