import { Interface, JsonRpcProvider, type Log, type Provider } from "ethers";
import {
  CAMPAIGN_ABI,
  LOG_LOOKBACKS,
  LOG_RPCS,
  MUTUAL_ABI,
  SEPOLIA_CHAIN_ID,
} from "@/lib/contracts";

export interface ActivityItem {
  key: string;
  /** Contract that emitted it. */
  address: string;
  name: string;
  args: readonly unknown[];
  txHash: string;
  blockNumber: number;
  logIndex: number;
  /** Filled from the block; null if the lookup failed. */
  timestamp: number | null;
}

const campaignIface = new Interface(CAMPAIGN_ABI);
const mutualIface = new Interface(MUTUAL_ABI);

function decode(logs: Log[], iface: Interface): ActivityItem[] {
  const out: ActivityItem[] = [];
  for (const log of logs) {
    let parsed;
    try {
      parsed = iface.parseLog({ topics: [...log.topics], data: log.data });
    } catch {
      continue; // not an event this ABI knows
    }
    if (!parsed) continue;
    out.push({
      key: `${log.transactionHash}-${log.index}`,
      address: log.address,
      name: parsed.name,
      args: parsed.args.toArray(),
      txHash: log.transactionHash,
      blockNumber: log.blockNumber,
      logIndex: log.index,
      timestamp: null,
    });
  }
  return out;
}

/**
 * Requests per JSON-RPC batch. ethers batches everything issued in one tick,
 * and an oversized batch is rate-limited by the gateway — which answers with
 * a single error object instead of an array. ethers then cannot match that
 * response to the requests it is waiting on, so every promise in the batch
 * stays pending forever. Keeping batches small avoids the whole class of hang.
 */
const BATCH_SIZE = 8;

/** No single request may stall the feed indefinitely. */
const REQUEST_TIMEOUT_MS = 12_000;

function withTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  return Promise.race([
    p,
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new Error(`${label} timed out`)), ms),
    ),
  ]);
}

let logProviders: JsonRpcProvider[] | null = null;

/** Built once, lazily, so nothing is constructed during SSR. */
function providers(): JsonRpcProvider[] {
  logProviders ??= LOG_RPCS.map(
    (url) =>
      new JsonRpcProvider(url, SEPOLIA_CHAIN_ID, {
        staticNetwork: true,
        batchMaxCount: BATCH_SIZE,
      }),
  );
  return logProviders;
}

/**
 * Endpoints differ in both availability and the block span they will scan,
 * neither of which is discoverable up front. Walk endpoints outermost and
 * ranges widest-first, returning the provider that worked so block lookups
 * can reuse it.
 */
async function getLogsAnywhere(
  addresses: string[],
): Promise<{ logs: Log[]; provider: Provider }> {
  let lastErr: unknown;
  for (const provider of providers()) {
    let latest: number;
    try {
      latest = await provider.getBlockNumber();
    } catch (e) {
      lastErr = e;
      continue; // endpoint is down — try the next one
    }
    for (const span of LOG_LOOKBACKS) {
      try {
        const logs = (await withTimeout(
          provider.getLogs({
            address: addresses,
            fromBlock: Math.max(0, latest - span),
            toBlock: latest,
          }),
          REQUEST_TIMEOUT_MS,
          "getLogs",
        )) as Log[];
        return { logs, provider };
      } catch (e) {
        lastErr = e;
      }
    }
  }
  throw lastErr;
}

/**
 * Reverse-chronological events for the given contracts. Campaign and mutual
 * addresses are queried separately because each needs its own ABI to decode,
 * but each group is a single request regardless of how many addresses it holds.
 */
export async function fetchActivity(
  campaignAddrs: string[],
  mutualAddr: string | null,
  limit: number,
): Promise<ActivityItem[]> {
  const empty = { logs: [] as Log[], provider: null as Provider | null };

  const [campaignRes, mutualRes] = await Promise.all([
    campaignAddrs.length ? getLogsAnywhere(campaignAddrs) : Promise.resolve(empty),
    mutualAddr ? getLogsAnywhere([mutualAddr]) : Promise.resolve(empty),
  ]);

  const provider = campaignRes.provider ?? mutualRes.provider;
  if (!provider) return [];

  const items = [
    ...decode(campaignRes.logs, campaignIface),
    ...decode(mutualRes.logs, mutualIface),
  ]
    .sort(
      (a, b) =>
        b.blockNumber - a.blockNumber || b.logIndex - a.logIndex,
    )
    .slice(0, limit);

  // timestamps only for what is actually shown, one lookup per distinct block,
  // in sequential chunks so each is a single modest batch rather than a burst
  const blocks = [...new Set(items.map((i) => i.blockNumber))];
  const times = new Map<number, number>();

  for (let i = 0; i < blocks.length; i += BATCH_SIZE) {
    const chunk = blocks.slice(i, i + BATCH_SIZE);
    try {
      await withTimeout(
        Promise.all(
          chunk.map(async (n) => {
            const b = await provider.getBlock(n);
            if (b) times.set(n, b.timestamp);
          }),
        ),
        REQUEST_TIMEOUT_MS,
        "getBlock",
      );
    } catch {
      // rows without a timestamp fall back to showing their block number
      break;
    }
  }

  return items.map((i) => ({ ...i, timestamp: times.get(i.blockNumber) ?? null }));
}
