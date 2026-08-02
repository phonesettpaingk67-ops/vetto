"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Interface, ZeroAddress, type JsonRpcProvider } from "ethers";
import { useWallet } from "@/components/WalletProvider";
import {
  CAMPAIGN_ABI,
  FACTORY_ABI,
  FACTORY_ADDRESS,
  MAX_CAMPAIGN_BPS,
  MUTUAL_ABI,
  MUTUAL_ADDRESS,
  STAGES,
  type Stage,
} from "@/lib/contracts";
import { multicall, pick, type Call } from "@/lib/multicall";
import { withRpc } from "@/lib/rpc";
import { nowSec } from "@/lib/format";

const campaignIface = new Interface(CAMPAIGN_ABI);
const factoryIface = new Interface(FACTORY_ABI);
const mutualIface = new Interface(MUTUAL_ABI);

/** What the registry list needs — available the moment the list loads. */
export interface CampaignSummary {
  addr: string;
  state: number;
  stage: Stage;
  creator: string;
  desc: string;
  goal: bigint;
  raised: bigint;
  backers: number;
  mine: bigint;
}

/** The rest, fetched per campaign and cached for the session. */
export interface CampaignDetail extends CampaignSummary {
  fundingDeadline: number;
  commitmentLock: number;
  deliveryDeadline: number;
  vetoEndsAt: number;
  released: boolean;
  vetoed: boolean;
  confirmed: boolean;
  vetoBps: number;
  confirmBps: number;
  bond: bigint;
  bondSettled: boolean;
}

export interface PoolData {
  balance: bigint;
  maxClaim: bigint;
  campaignCap: bigint;
  totalWeight: bigint;
  paidOut: bigint;
  owner: string;
  factory: string;
  myWeight: bigint;
  pending: bigint;
}

export interface ClaimData {
  id: number;
  claimant: string;
  campaign: string;
  amount: bigint;
  votingEnds: number;
  approve: bigint;
  reject: bigint;
  resolved: boolean;
  approved: boolean;
  voted: boolean;
}

const IDLE_MS = 12_000;
const URGENT_MS = 4_000;
const URGENT_WINDOW = 30;
const EXPIRY_RETRIES = [2_000, 4_000, 6_000];
const MAX_CAMPAIGNS = 50;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const key = (a: string) => a.toLowerCase();

/** The deadline a campaign is currently counting toward, or 0 if none. */
export function activeDeadline(c: CampaignDetail | null): number {
  if (!c) return 0;
  if (c.state === 0) return c.fundingDeadline;
  if (c.state === 3) return c.vetoEndsAt;
  if (c.state === 6) return c.deliveryDeadline;
  return 0;
}

/** The eleven detail-only reads, as one multicall. */
async function loadDetailCalls(
  p: JsonRpcProvider,
  addr: string,
  who: string,
  base: CampaignSummary,
): Promise<CampaignDetail> {
  const fns = [
    "fundingDeadline", "commitmentLock", "deliveryDeadline", "vetoEndsAt",
    "fundsReleased", "bond", "bondSettled", "vetoBps", "confirmationBps",
  ];
  const calls: Call[] = fns.map((fn) => ({ target: addr, iface: campaignIface, fn }));
  calls.push({ target: addr, iface: campaignIface, fn: "hasVetoed", args: [who] });
  calls.push({ target: addr, iface: campaignIface, fn: "hasConfirmed", args: [who] });

  const r = await multicall(p, calls);

  return {
    ...base,
    fundingDeadline: Number(pick(r, 0, 0n)),
    commitmentLock: Number(pick(r, 1, 0n)),
    deliveryDeadline: Number(pick(r, 2, 0n)),
    vetoEndsAt: Number(pick(r, 3, 0n)),
    released: pick(r, 4, false),
    bond: pick(r, 5, 0n),
    bondSettled: pick(r, 6, false),
    vetoBps: Number(pick(r, 7, 0n)),
    confirmBps: Number(pick(r, 8, 0n)),
    vetoed: pick(r, 9, false),
    confirmed: pick(r, 10, false),
  };
}

export function useChainData(selectedAddr: string | null) {
  const { account, busy } = useWallet();

  const mutualAddr = MUTUAL_ADDRESS;
  const factoryAddr = FACTORY_ADDRESS;

  const [campaigns, setCampaigns] = useState<CampaignSummary[]>([]);
  const [detailCache, setDetailCache] = useState<Record<string, CampaignDetail>>({});
  const [pool, setPool] = useState<PoolData | null>(null);
  const [claims, setClaims] = useState<ClaimData[]>([]);
  const [remaining, setRemaining] = useState<Record<string, bigint>>({});
  const [loading, setLoading] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);
  const [rpcDown, setRpcDown] = useState(false);

  const busyRef = useRef(busy);
  busyRef.current = busy;
  const selectedRef = useRef(selectedAddr);
  selectedRef.current = selectedAddr;
  const accountRef = useRef(account);
  accountRef.current = account;
  const campaignsRef = useRef<CampaignSummary[]>([]);
  const claimsRef = useRef<ClaimData[]>([]);
  const detailRef = useRef<CampaignDetail | null>(null);
  const lastRunRef = useRef(0);
  const inFlightRef = useRef<Promise<void> | null>(null);
  const detailInFlight = useRef<Set<string>>(new Set());

  /** The open campaign's summary — in memory as soon as the list has loaded. */
  const summary = useMemo(
    () =>
      selectedAddr
        ? (campaigns.find((c) => key(c.addr) === key(selectedAddr)) ?? null)
        : null,
    [campaigns, selectedAddr],
  );

  /**
   * Keyed by address, so switching campaigns can never show the previous
   * one's numbers while the new fetch is still out.
   */
  const detail = selectedAddr ? (detailCache[key(selectedAddr)] ?? null) : null;
  detailRef.current = detail;

  /**
   * Everything except per-campaign detail, as two requests: one to learn the
   * registry contents and pool state, then one for every per-row read.
   */
  const loadAll = useCallback(
    async (p: JsonRpcProvider, who: string) => {
      const first: Call[] = [
        { target: factoryAddr, iface: factoryIface, fn: "getCampaigns", args: [0, MAX_CAMPAIGNS] },
        { target: mutualAddr, iface: mutualIface, fn: "poolBalance" },
        { target: mutualAddr, iface: mutualIface, fn: "maxClaimNow" },
        { target: mutualAddr, iface: mutualIface, fn: "totalMemberWeight" },
        { target: mutualAddr, iface: mutualIface, fn: "totalPaidOut" },
        { target: mutualAddr, iface: mutualIface, fn: "owner" },
        { target: mutualAddr, iface: mutualIface, fn: "factory" },
        { target: mutualAddr, iface: mutualIface, fn: "memberWeight", args: [who] },
        { target: mutualAddr, iface: mutualIface, fn: "pendingPayout", args: [who] },
        { target: mutualAddr, iface: mutualIface, fn: "claimCount" },
      ];
      const a = await multicall(p, first);

      const addrs = pick<string[]>(a, 0, []);
      const balance = pick(a, 1, 0n);
      const poolData: PoolData = {
        balance,
        maxClaim: pick(a, 2, 0n),
        campaignCap: (balance * BigInt(MAX_CAMPAIGN_BPS)) / 10_000n,
        totalWeight: pick(a, 3, 0n),
        paidOut: pick(a, 4, 0n),
        owner: pick(a, 5, ZeroAddress),
        factory: pick(a, 6, ZeroAddress),
        myWeight: pick(a, 7, 0n),
        pending: pick(a, 8, 0n),
      };
      const claimCount = Number(pick(a, 9, 0n));
      const ids = Array.from(
        { length: Math.min(claimCount, MAX_CAMPAIGNS) },
        (_, i) => claimCount - 1 - i,
      );

      // one request for every per-campaign and per-claim read
      const second: Call[] = [];
      for (const addr of addrs) {
        second.push(
          { target: addr, iface: campaignIface, fn: "state" },
          { target: addr, iface: campaignIface, fn: "creator" },
          { target: addr, iface: campaignIface, fn: "description" },
          { target: addr, iface: campaignIface, fn: "goal" },
          { target: addr, iface: campaignIface, fn: "totalRaised" },
          { target: addr, iface: campaignIface, fn: "backerCount" },
          { target: addr, iface: campaignIface, fn: "donations", args: [who] },
          // cheap inside the batch, and it saves a follow-up round trip
          { target: mutualAddr, iface: mutualIface, fn: "campaignRemaining", args: [addr] },
        );
      }
      for (const id of ids) {
        second.push(
          { target: mutualAddr, iface: mutualIface, fn: "getClaim", args: [id] },
          { target: mutualAddr, iface: mutualIface, fn: "hasVoted", args: [id, who] },
        );
      }

      const b = await multicall(p, second);

      const rows: CampaignSummary[] = [];
      const rem: Record<string, bigint> = {};
      addrs.forEach((addr, i) => {
        const o = i * 8;
        const st = Number(pick(b, o, 0n));
        rows.push({
          addr,
          state: st,
          stage: STAGES[st],
          creator: pick(b, o + 1, ZeroAddress),
          desc: pick(b, o + 2, ""),
          goal: pick(b, o + 3, 0n),
          raised: pick(b, o + 4, 0n),
          backers: Number(pick(b, o + 5, 0n)),
          mine: pick(b, o + 6, 0n),
        });
        rem[addr] = pick(b, o + 7, 0n);
      });

      const base = addrs.length * 8;
      const claimRows: ClaimData[] = ids.map((id, i) => {
        // getClaim returns eight flat values, so the decoded row IS the tuple
        const c = (b[base + i * 2] ?? []) as unknown as [
          string, string, bigint, bigint, bigint, bigint, boolean, boolean,
        ];
        return {
          id,
          claimant: c[0] ?? ZeroAddress,
          campaign: c[1] ?? ZeroAddress,
          amount: c[2] ?? 0n,
          votingEnds: Number(c[3] ?? 0n),
          approve: c[4] ?? 0n,
          reject: c[5] ?? 0n,
          resolved: c[6] ?? false,
          approved: c[7] ?? false,
          voted: pick(b, base + i * 2 + 1, false),
        };
      });

      return { rows, poolData, claimRows, rem };
    },
    [factoryAddr, mutualAddr],
  );

  /**
   * Detail runs on its own request rather than inside the refresh, so opening
   * a campaign never waits on the registry, pool and claims being re-read.
   */
  const fetchDetail = useCallback(
    async (addr: string) => {
      const k = key(addr);
      if (detailInFlight.current.has(k)) return;
      detailInFlight.current.add(k);
      try {
        const who = accountRef.current ?? ZeroAddress;
        const base =
          campaignsRef.current.find((c) => key(c.addr) === k) ??
          ({
            addr, state: 0, stage: STAGES[0], creator: ZeroAddress, desc: "",
            goal: 0n, raised: 0n, backers: 0, mine: 0n,
          } satisfies CampaignSummary);

        const full = await withRpc((p) => loadDetailCalls(p, addr, who, base));
        setDetailCache((prev) => ({ ...prev, [k]: full }));
      } catch {
        // quiet — the poll will try again
      } finally {
        detailInFlight.current.delete(k);
      }
    },
    [],
  );

  const runRefresh = useCallback(async (): Promise<void> => {
    lastRunRef.current = Date.now();
    setLoading(true);
    const who = accountRef.current ?? ZeroAddress;

    try {
      const { rows, poolData, claimRows, rem } = await withRpc((p) => loadAll(p, who));

      setCampaigns(rows);
      setPool(poolData);
      setClaims(claimRows);
      setRemaining(rem);
      campaignsRef.current = rows;
      claimsRef.current = claimRows;

      setRpcDown(false);
      setLastUpdated(Date.now());
    } catch {
      setRpcDown(true);
    } finally {
      setLoading(false);
    }
  }, [loadAll]);

  const refresh = useCallback(async (): Promise<void> => {
    if (inFlightRef.current) await inFlightRef.current.catch(() => {});
    const run = runRefresh();
    inFlightRef.current = run;
    try {
      await run;
    } finally {
      if (inFlightRef.current === run) inFlightRef.current = null;
    }
    // the open campaign's detail refreshes alongside, not behind
    const sel = selectedRef.current;
    if (sel) void fetchDetail(sel);
  }, [runRefresh, fetchDetail]);

  const watchExpiry = useCallback(async () => {
    const before = detailRef.current?.state ?? null;
    for (const wait of EXPIRY_RETRIES) {
      await sleep(wait);
      await refresh();
      if ((detailRef.current?.state ?? null) !== before) return;
    }
  }, [refresh]);

  // account-specific fields are baked into the cache, so it cannot survive a
  // change of account
  useEffect(() => {
    setDetailCache({});
  }, [account]);

  useEffect(() => {
    void refresh();
  }, [refresh, account]);

  // opening a campaign fetches its detail immediately and independently
  useEffect(() => {
    if (selectedAddr) void fetchDetail(selectedAddr);
  }, [selectedAddr, fetchDetail]);

  useEffect(() => {
    const t = setInterval(() => {
      if (busyRef.current || inFlightRef.current) return;
      const now = nowSec();
      const d = activeDeadline(detailRef.current);
      const soon =
        (d > 0 && d - now <= URGENT_WINDOW) ||
        claimsRef.current.some(
          (c) => !c.resolved && c.votingEnds > now && c.votingEnds - now <= URGENT_WINDOW,
        );
      const gap = soon ? URGENT_MS : IDLE_MS;
      if (Date.now() - lastRunRef.current >= gap) void refresh();
    }, 1_000);
    return () => clearInterval(t);
  }, [refresh]);

  const factoryWired = !!pool && pool.factory !== ZeroAddress;
  const detailLoading =
    !!selectedAddr && !detail && detailInFlight.current.has(key(selectedAddr));

  return {
    mutualAddr,
    factoryAddr,
    campaigns,
    /** Instant, from the list. */
    summary,
    /** Fills in behind it. */
    detail,
    detailLoading,
    pool,
    claims,
    remaining,
    loading,
    lastUpdated,
    rpcDown,
    refresh,
    watchExpiry,
    factoryWired,
  };
}
