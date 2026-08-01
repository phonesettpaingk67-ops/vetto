"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Contract, ZeroAddress, type JsonRpcProvider } from "ethers";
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
import { withRpc } from "@/lib/rpc";
import { nowSec } from "@/lib/format";

/** Contract methods are looked up by name from the ABI at runtime. */
type ReadContract = Contract &
  Record<string, (...args: unknown[]) => Promise<unknown>>;

/** What the registry list needs. Deliberately small — it is fetched per campaign. */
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

/** The rest, fetched only for the campaign actually open. */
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
/** Below this many seconds to a deadline, poll at URGENT_MS. */
const URGENT_WINDOW = 30;
/** After a deadline passes, the chain needs a block or two to agree. */
const EXPIRY_RETRIES = [2_000, 4_000, 6_000];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The deadline a campaign is currently counting toward, or 0 if none. */
export function activeDeadline(c: CampaignDetail | null): number {
  if (!c) return 0;
  if (c.state === 0) return c.fundingDeadline;
  if (c.state === 3) return c.vetoEndsAt;
  if (c.state === 6) return c.deliveryDeadline;
  return 0;
}

export function useChainData(selectedAddr: string | null) {
  const { account, busy } = useWallet();

  const mutualAddr = MUTUAL_ADDRESS;
  const factoryAddr = FACTORY_ADDRESS;

  const [campaigns, setCampaigns] = useState<CampaignSummary[]>([]);
  const [detail, setDetail] = useState<CampaignDetail | null>(null);
  const [pool, setPool] = useState<PoolData | null>(null);
  const [claims, setClaims] = useState<ClaimData[]>([]);
  const [remaining, setRemaining] = useState<Record<string, bigint>>({});
  const [loading, setLoading] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);
  const [rpcDown, setRpcDown] = useState(false);

  // read inside timers without restarting them
  const busyRef = useRef(busy);
  busyRef.current = busy;
  const selectedRef = useRef(selectedAddr);
  selectedRef.current = selectedAddr;
  const accountRef = useRef(account);
  accountRef.current = account;
  const detailRef = useRef<CampaignDetail | null>(null);
  const deadlinesRef = useRef<number[]>([]);
  const lastRunRef = useRef(0);
  const inFlightRef = useRef<Promise<void> | null>(null);

  const loadCampaigns = useCallback(
    async (p: JsonRpcProvider, who: string | null): Promise<CampaignSummary[]> => {
      const factory = new Contract(factoryAddr, FACTORY_ABI, p) as ReadContract;
      const count = Number(await factory.campaignCount());
      if (count === 0) return [];

      const addrs = (await factory.getCampaigns(0, Math.min(count, 50))) as string[];

      // six fields each, issued together so ethers batches them
      return Promise.all(
        addrs.map(async (addr): Promise<CampaignSummary> => {
          const c = new Contract(addr, CAMPAIGN_ABI, p) as ReadContract;
          const [st, creator, desc, goal, raised, backers, mine] =
            (await Promise.all([
              c.state(),
              c.creator(),
              c.description(),
              c.goal(),
              c.totalRaised(),
              c.backerCount(),
              who ? c.donations(who) : Promise.resolve(0n),
            ])) as [bigint, string, string, bigint, bigint, bigint, bigint];

          return {
            addr,
            state: Number(st),
            stage: STAGES[Number(st)],
            creator,
            desc,
            goal,
            raised,
            backers: Number(backers),
            mine,
          };
        }),
      );
    },
    [factoryAddr],
  );

  const loadDetail = useCallback(
    async (
      p: JsonRpcProvider,
      base: CampaignSummary,
      who: string | null,
    ): Promise<CampaignDetail> => {
      const c = new Contract(base.addr, CAMPAIGN_ABI, p) as ReadContract;
      const [
        fundingDeadline, commitmentLock, deliveryDeadline, vetoEndsAt,
        released, bond, bondSettled, vetoBps, confirmBps, vetoed, confirmed,
      ] = (await Promise.all([
        c.fundingDeadline(),
        c.commitmentLock(),
        c.deliveryDeadline(),
        c.vetoEndsAt(),
        c.fundsReleased(),
        c.bond(),
        c.bondSettled(),
        c.vetoBps(),
        c.confirmationBps(),
        who ? c.hasVetoed(who) : Promise.resolve(false),
        who ? c.hasConfirmed(who) : Promise.resolve(false),
      ])) as [
        bigint, bigint, bigint, bigint, boolean, bigint,
        boolean, bigint, bigint, boolean, boolean,
      ];

      return {
        ...base,
        fundingDeadline: Number(fundingDeadline),
        commitmentLock: Number(commitmentLock),
        deliveryDeadline: Number(deliveryDeadline),
        vetoEndsAt: Number(vetoEndsAt),
        released,
        bond,
        bondSettled,
        vetoBps: Number(vetoBps),
        confirmBps: Number(confirmBps),
        vetoed,
        confirmed,
      };
    },
    [],
  );

  const loadPool = useCallback(
    async (p: JsonRpcProvider, who: string | null): Promise<PoolData> => {
      const m = new Contract(mutualAddr, MUTUAL_ABI, p) as ReadContract;
      const [balance, maxClaim, totalWeight, paidOut, owner, factory, myWeight, pending] =
        (await Promise.all([
          m.poolBalance(),
          m.maxClaimNow(),
          m.totalMemberWeight(),
          m.totalPaidOut(),
          m.owner(),
          m.factory(),
          who ? m.memberWeight(who) : Promise.resolve(0n),
          who ? m.pendingPayout(who) : Promise.resolve(0n),
        ])) as [bigint, bigint, bigint, bigint, string, string, bigint, bigint];

      return {
        balance,
        maxClaim,
        campaignCap: (balance * BigInt(MAX_CAMPAIGN_BPS)) / 10_000n,
        totalWeight,
        paidOut,
        owner,
        factory,
        myWeight,
        pending,
      };
    },
    [mutualAddr],
  );

  const loadClaims = useCallback(
    async (p: JsonRpcProvider, who: string | null): Promise<ClaimData[]> => {
      const m = new Contract(mutualAddr, MUTUAL_ABI, p) as ReadContract;
      const count = Number(await m.claimCount());
      if (count === 0) return [];
      const ids = Array.from({ length: Math.min(count, 50) }, (_, i) => count - 1 - i);

      return Promise.all(
        ids.map(async (id): Promise<ClaimData> => {
          const [c, voted] = (await Promise.all([
            m.getClaim(id),
            who ? m.hasVoted(id, who) : Promise.resolve(false),
          ])) as [
            [string, string, bigint, bigint, bigint, bigint, boolean, boolean],
            boolean,
          ];
          return {
            id,
            claimant: c[0],
            campaign: c[1],
            amount: c[2],
            votingEnds: Number(c[3]),
            approve: c[4],
            reject: c[5],
            resolved: c[6],
            approved: c[7],
            voted,
          };
        }),
      );
    },
    [mutualAddr],
  );

  /** How much of the pool is still available to a given failed campaign. */
  const loadRemaining = useCallback(
    async (p: JsonRpcProvider, addrs: string[]): Promise<Record<string, bigint>> => {
      if (addrs.length === 0) return {};
      const m = new Contract(mutualAddr, MUTUAL_ABI, p) as ReadContract;
      const values = (await Promise.all(
        addrs.map((a) => m.campaignRemaining(a)),
      )) as bigint[];
      return Object.fromEntries(addrs.map((a, i) => [a, values[i]]));
    },
    [mutualAddr],
  );

  /**
   * Never drops a request. A caller that asks mid-flight — a selection
   * change, an expiry retry — waits for the pass in progress and then gets a
   * genuinely fresh one, because being handed the previous pass's data would
   * mean reading state from before the thing it is waiting on.
   */
  const runRefresh = useCallback(async (): Promise<void> => {
    lastRunRef.current = Date.now();
    setLoading(true);

    const who = accountRef.current;
    const wanted = selectedRef.current;

    try {
      await withRpc(async (p) => {
        const [summaries, poolData, claimRows] = await Promise.all([
          loadCampaigns(p, who),
          loadPool(p, who),
          loadClaims(p, who),
        ]);

        const base = wanted
          ? summaries.find((c) => c.addr.toLowerCase() === wanted.toLowerCase())
          : undefined;
        const full = base ? await loadDetail(p, base, who) : null;

        // only campaigns this account could actually claim against
        const claimable = who
          ? summaries.filter((c) => c.state === 8 && c.mine > 0n).map((c) => c.addr)
          : [];
        const rem = await loadRemaining(p, claimable);

        setCampaigns(summaries);
        setPool(poolData);
        setClaims(claimRows);
        setDetail(full);
        setRemaining(rem);
        detailRef.current = full;

        // what the poll interval should watch
        const open = claimRows
          .filter((c) => !c.resolved && c.votingEnds > nowSec())
          .map((c) => c.votingEnds);
        const d = activeDeadline(full);
        deadlinesRef.current = d > 0 ? [d, ...open] : open;
      });

      setRpcDown(false);
      setLastUpdated(Date.now());
    } catch {
      // every endpoint refused. Stay quiet in the UI beyond the header marker
      // and let the next tick try again — transport noise is not the user's
      // problem unless it persists.
      setRpcDown(true);
    } finally {
      setLoading(false);
    }
  }, [loadCampaigns, loadDetail, loadPool, loadClaims, loadRemaining]);

  const refresh = useCallback(async (): Promise<void> => {
    if (inFlightRef.current) await inFlightRef.current.catch(() => {});

    const run = runRefresh();
    inFlightRef.current = run;
    try {
      await run;
    } finally {
      if (inFlightRef.current === run) inFlightRef.current = null;
    }
  }, [runRefresh]);

  /**
   * Called when a countdown hits zero. The chain's block.timestamp trails the
   * local clock, so wait before asking, then ask again if the state has not
   * moved yet — on Sepolia the new state can be a block or two behind.
   */
  const watchExpiry = useCallback(async () => {
    const before = detailRef.current?.state ?? null;
    for (const wait of EXPIRY_RETRIES) {
      await sleep(wait);
      await refresh();
      if ((detailRef.current?.state ?? null) !== before) return;
    }
  }, [refresh]);

  // mount, and again whenever the account or the open campaign changes.
  // `refresh` is stable, so this fires only on those changes.
  useEffect(() => {
    void refresh();
  }, [refresh, account, selectedAddr]);

  /**
   * One ticker rather than an interval per rate, so the cadence can change
   * without tearing down and rebuilding timers.
   */
  useEffect(() => {
    const t = setInterval(() => {
      if (busyRef.current || inFlightRef.current) return;
      const now = nowSec();
      const soon = deadlinesRef.current.some(
        (d) => d > 0 && d - now <= URGENT_WINDOW,
      );
      const gap = soon ? URGENT_MS : IDLE_MS;
      if (Date.now() - lastRunRef.current >= gap) void refresh();
    }, 1_000);
    return () => clearInterval(t);
  }, [refresh]);

  const factoryWired = !!pool && pool.factory !== ZeroAddress;

  return {
    mutualAddr,
    factoryAddr,
    campaigns,
    detail,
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
