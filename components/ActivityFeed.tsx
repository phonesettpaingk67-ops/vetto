"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { AddressLink, Panel, TxLink } from "@/components/ui";
import { fetchActivity, type ActivityItem } from "@/lib/activity";
import { eth, errMsg, timeAgo } from "@/lib/format";

/** Colour per event family, so the feed can be scanned rather than read. */
const EVENT_COLOR: Record<string, string> = {
  DonationReceived: "var(--ok)",
  PledgeWithdrawn: "var(--amber)",
  RefundClaimed: "var(--amber)",
  WithdrawalRequested: "var(--amber)",
  VetoCast: "var(--red)",
  WithdrawalVetoed: "var(--red)",
  FundsReleased: "var(--ok)",
  DeliveryConfirmed: "var(--cyan)",
  CampaignDelivered: "var(--ok)",
  BondReclaimed: "var(--ok)",
  BondSlashed: "var(--red)",
  LevyReceived: "var(--ok)",
  MemberJoined: "var(--cyan)",
  ClaimFiled: "var(--amber)",
  VoteCast: "var(--cyan)",
  ClaimResolved: "var(--ok)",
  PayoutWithdrawn: "var(--ok)",
};

const wei = (v: unknown) => eth(v as bigint);
const addr = (v: unknown) => <AddressLink addr={v as string} />;
const id = (v: unknown) => `#${(v as bigint).toString()}`;

/** The values worth showing for each event, in the contract's own terms. */
function describe(name: string, a: readonly unknown[]): ReactNode {
  switch (name) {
    case "DonationReceived":
      return <>{addr(a[0])} backed {wei(a[1])} ETH · total {wei(a[2])}</>;
    case "PledgeWithdrawn":
      return <>{addr(a[0])} pulled {wei(a[1])} ETH · total {wei(a[2])}</>;
    case "RefundClaimed":
      return <>{addr(a[0])} refunded {wei(a[1])} ETH</>;
    case "WithdrawalRequested":
      return <>creator asked to withdraw · veto window opened</>;
    case "VetoCast":
      return <>{addr(a[0])} vetoed with {wei(a[1])} ETH · total {wei(a[2])}</>;
    case "WithdrawalVetoed":
      return <>release blocked at {wei(a[0])} ETH of veto weight</>;
    case "FundsReleased":
      return (
        <>
          {wei(a[0])} ETH to creator · {wei(a[1])} levy · {wei(a[2])} fee
        </>
      );
    case "DeliveryConfirmed":
      return <>{addr(a[0])} confirmed with {wei(a[1])} ETH · total {wei(a[2])}</>;
    case "CampaignDelivered":
      return <>delivered at {wei(a[0])} ETH confirmed</>;
    case "BondReclaimed":
      return <>{addr(a[0])} reclaimed {wei(a[1])} ETH bond</>;
    case "BondSlashed":
      return <>{wei(a[0])} ETH bond slashed into the pool</>;
    case "LevyReceived":
      return <>{wei(a[1])} ETH levy from {addr(a[0])} · pool {wei(a[2])}</>;
    case "MemberJoined":
      return <>{addr(a[0])} joined via {addr(a[1])} · {wei(a[2])} ETH weight</>;
    case "ClaimFiled":
      return (
        <>
          claim {id(a[0])} by {addr(a[1])} against {addr(a[2])} for {wei(a[3])} ETH
        </>
      );
    case "VoteCast":
      return (
        <>
          {addr(a[1])} {a[2] ? "supported" : "objected to"} claim {id(a[0])} with{" "}
          {wei(a[3])} ETH
        </>
      );
    case "ClaimResolved":
      return (
        <>
          claim {id(a[0])} {a[1] ? `paid ${wei(a[2])} ETH` : "blocked"}
        </>
      );
    case "PayoutWithdrawn":
      return <>{addr(a[0])} withdrew {wei(a[1])} ETH</>;
    default:
      return null;
  }
}

export default function ActivityFeed({
  campaignAddrs,
  mutualAddr = null,
  limit = 40,
  showSource = false,
}: {
  campaignAddrs: string[];
  mutualAddr?: string | null;
  limit?: number;
  /** Show which contract emitted each event — only useful in the global feed. */
  showSource?: boolean;
}) {
  const [items, setItems] = useState<ActivityItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  // a stable key, so a new array identity each render does not refetch
  const addrKey = campaignAddrs.join(",");

  const load = useCallback(async () => {
    try {
      setError(null);
      setItems(
        await fetchActivity(addrKey ? addrKey.split(",") : [], mutualAddr, limit),
      );
    } catch (e) {
      setError(errMsg(e));
      setItems([]);
    }
  }, [addrKey, mutualAddr, limit]);

  useEffect(() => {
    void load();
  }, [load]);

  if (items === null) {
    return <div className="hint">Reading events from Sepolia…</div>;
  }
  if (error) {
    return <div className="hint">Could not load events — {error}</div>;
  }
  if (items.length === 0) {
    return <div className="hint">No events yet.</div>;
  }

  return (
    <div>
      {items.map((it) => (
        <div key={it.key} className="feedrow">
          <span
            className="mono feed-name"
            style={{ color: EVENT_COLOR[it.name] ?? "var(--ink2)" }}
          >
            {it.name}
          </span>
          <span className="mono feed-detail">{describe(it.name, it.args)}</span>
          <span className="mono feed-meta">
            {showSource && (
              <>
                <AddressLink addr={it.address} />
                {" · "}
              </>
            )}
            {it.timestamp ? timeAgo(it.timestamp) : `block ${it.blockNumber}`}
            {" · "}
            <TxLink hash={it.txHash} label="tx ↗" />
          </span>
        </div>
      ))}
    </div>
  );
}

export function ActivityPanel(props: React.ComponentProps<typeof ActivityFeed>) {
  return (
    <Panel>
      <ActivityFeed {...props} />
    </Panel>
  );
}
