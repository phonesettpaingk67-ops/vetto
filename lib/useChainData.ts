"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ZeroAddress } from "ethers";
import { useWallet } from "@/components/WalletProvider";
import {
  CAMPAIGN_ABI,
  FACTORY_ABI,
  FACTORY_ADDRESS,
  MUTUAL_ABI,
  MUTUAL_ADDRESS,
  STAGES,
  type Stage,
} from "@/lib/contracts";
import { errMsg } from "@/lib/format";

export interface CampaignData {
  addr: string;
  state: number;
  stage: Stage;
  creator: string;
  desc: string;
  goal: bigint;
  raised: bigint;
  fundingDeadline: number;
  commitmentLock: number;
  deliveryDeadline: number;
  vetoEndsAt: number;
  backers: number;
  released: boolean;
  mine: bigint;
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

const REFRESH_MS = 12_000;

export function useChainData() {
  const { provider, account, read, busy, notify } = useWallet();

  const [mutualAddr, setMutualAddr] = useState(MUTUAL_ADDRESS);
  const [factoryAddr, setFactoryAddr] = useState(FACTORY_ADDRESS);
  const [campaigns, setCampaigns] = useState<CampaignData[]>([]);
  const [pool, setPool] = useState<PoolData | null>(null);
  const [claims, setClaims] = useState<ClaimData[]>([]);
  const [loading, setLoading] = useState(false);

  // keep the latest busy flag without re-creating the interval
  const busyRef = useRef(busy);
  busyRef.current = busy;

  const loadCampaigns = useCallback(async () => {
    const factory = read(factoryAddr, FACTORY_ABI);
    if (!factory) {
      setCampaigns([]);
      return;
    }
    const count = Number(await factory.campaignCount());
    if (count === 0) {
      setCampaigns([]);
      return;
    }
    const addrs: string[] = await factory.getCampaigns(0, Math.min(count, 50));

    const rows = await Promise.all(
      addrs.map(async (addr): Promise<CampaignData> => {
        const c = read(addr, CAMPAIGN_ABI)!;
        const [
          st, creator, desc, goal, raised,
          fundingDeadline, commitmentLock, deliveryDeadline,
          vetoEndsAt, backers, released, bond, bondSettled,
          vetoBps, confirmBps,
        ] = await Promise.all([
          c.state(), c.creator(), c.description(), c.goal(), c.totalRaised(),
          c.fundingDeadline(), c.commitmentLock(), c.deliveryDeadline(),
          c.vetoEndsAt(), c.backerCount(), c.fundsReleased(), c.bond(),
          c.bondSettled(), c.vetoBps(), c.confirmationBps(),
        ]);

        let mine = 0n;
        let vetoed = false;
        let confirmed = false;
        if (account) {
          [mine, vetoed, confirmed] = await Promise.all([
            c.donations(account),
            c.hasVetoed(account),
            c.hasConfirmed(account),
          ]);
        }

        return {
          addr,
          state: Number(st),
          stage: STAGES[Number(st)],
          creator,
          desc,
          goal,
          raised,
          fundingDeadline: Number(fundingDeadline),
          commitmentLock: Number(commitmentLock),
          deliveryDeadline: Number(deliveryDeadline),
          vetoEndsAt: Number(vetoEndsAt),
          backers: Number(backers),
          released,
          mine,
          vetoed,
          confirmed,
          vetoBps: Number(vetoBps),
          confirmBps: Number(confirmBps),
          bond,
          bondSettled,
        };
      }),
    );
    setCampaigns(rows);
  }, [read, factoryAddr, account]);

  const loadPool = useCallback(async () => {
    const m = read(mutualAddr, MUTUAL_ABI);
    if (!m) {
      setPool(null);
      return;
    }
    const [balance, maxClaim, totalWeight, paidOut, owner, factory] =
      await Promise.all([
        m.poolBalance(), m.maxClaimNow(), m.totalMemberWeight(),
        m.totalPaidOut(), m.owner(), m.factory(),
      ]);

    let myWeight = 0n;
    let pending = 0n;
    if (account) {
      [myWeight, pending] = await Promise.all([
        m.memberWeight(account),
        m.pendingPayout(account),
      ]);
    }
    setPool({ balance, maxClaim, totalWeight, paidOut, owner, factory, myWeight, pending });
  }, [read, mutualAddr, account]);

  const loadClaims = useCallback(async () => {
    const m = read(mutualAddr, MUTUAL_ABI);
    if (!m) {
      setClaims([]);
      return;
    }
    const count = Number(await m.claimCount());
    const ids = Array.from({ length: Math.min(count, 50) }, (_, i) => count - 1 - i);

    const rows = await Promise.all(
      ids.map(async (id): Promise<ClaimData> => {
        const c = await m.getClaim(id);
        const voted = account ? await m.hasVoted(id, account) : false;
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
    setClaims(rows);
  }, [read, mutualAddr, account]);

  const refresh = useCallback(async () => {
    if (!provider) return;
    setLoading(true);
    try {
      await Promise.all([loadCampaigns(), loadPool(), loadClaims()]);
    } catch (e) {
      notify(errMsg(e), true);
    } finally {
      setLoading(false);
    }
  }, [provider, loadCampaigns, loadPool, loadClaims, notify]);

  // initial load once a provider exists
  useEffect(() => {
    if (provider) void refresh();
  }, [provider, refresh]);

  // poll, but never while a transaction is in flight
  useEffect(() => {
    if (!provider) return;
    const t = setInterval(() => {
      if (!busyRef.current) void refresh();
    }, REFRESH_MS);
    return () => clearInterval(t);
  }, [provider, refresh]);

  const factoryWired = !!pool && pool.factory !== ZeroAddress;
  const isOwner =
    !!pool && !!account && pool.owner.toLowerCase() === account.toLowerCase();

  return {
    mutualAddr, setMutualAddr,
    factoryAddr, setFactoryAddr,
    campaigns, pool, claims,
    loading, refresh,
    factoryWired, isOwner,
  };
}
