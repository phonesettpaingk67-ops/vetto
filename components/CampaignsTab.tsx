"use client";

import { useState } from "react";
import { parseEther } from "ethers";
import { useWallet } from "@/components/WalletProvider";
import {
  AddressLink,
  ConnectHint,
  Fill,
  KeyRow,
  Panel,
  Pill,
} from "@/components/ui";
import { BOND_BPS, FACTORY_ABI, STAGE_COLOR } from "@/lib/contracts";
import { eth } from "@/lib/format";
import type { CampaignSummary } from "@/lib/useChainData";

type Chain = ReturnType<typeof import("@/lib/useChainData").useChainData>;

export default function CampaignsTab({
  data,
  onSelect,
}: {
  data: Chain;
  onSelect: (addr: string) => void;
}) {
  const { account, busy, notify, send } = useWallet();
  const { campaigns, factoryAddr, refresh } = data;

  const [goal, setGoal] = useState("0.01");
  const [fundingMins, setFundingMins] = useState("15");
  const [deliveryMins, setDeliveryMins] = useState("8");
  const [desc, setDesc] = useState("Test campaign");

  // 20% of goal, previewed before the wallet opens
  const bondPreview = (() => {
    try {
      return eth((parseEther(goal || "0") * BOND_BPS) / 10_000n);
    } catch {
      return "—";
    }
  })();

  const create = async () => {
    let wei: bigint;
    try {
      wei = parseEther(goal || "0");
    } catch {
      notify("INVALID GOAL AMOUNT", true);
      return;
    }
    if (wei === 0n) {
      notify("GOAL MUST BE ABOVE ZERO", true);
      return;
    }
    if (Number(fundingMins) < 10) {
      notify("FUNDING WINDOW MINIMUM IS 10 MINUTES", true);
      return;
    }
    const bond = (wei * BOND_BPS) / 10_000n;
    const ok = await send(
      (c) =>
        c.createCampaign(wei, fundingMins, deliveryMins, desc || "Untitled", {
          value: bond,
        }),
      factoryAddr,
      FACTORY_ABI,
      "CREATE CAMPAIGN + BOND",
    );
    if (ok) await refresh();
  };

  return (
    <div className="grid2">
      <div>
        <div className="row" style={{ marginBottom: 14 }}>
          <span className="hdr">CAMPAIGN REGISTRY</span>
          <span className="mono" style={{ fontSize: 10, color: "var(--faint)" }}>
            {campaigns.length} TOTAL
          </span>
        </div>

        {campaigns.length === 0 ? (
          <Panel>
            <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 10 }}>
              Nothing has been funded yet.
            </div>
            <div className="hint" style={{ marginBottom: 12 }}>
              Vetto is crowdfunding where the money does not simply leave once a
              goal is reached. When a creator asks to withdraw, backers get a
              window to veto the release — and if enough weight objects, the
              funds are refunded instead. Every successful release also pays a
              levy into a mutual pool, which partly compensates backers of
              campaigns that take the money and never deliver.
            </div>
            <div className="hint">
              To start one, fill in the form alongside and post a bond of 20% of
              your goal. You get it back on delivery, or if the campaign fails or
              is vetoed — and lose it to the pool if you take the funds and never
              deliver. Campaigns run on Sepolia, so it costs only test ETH.
            </div>
          </Panel>
        ) : (
          <div className="cards">
            {campaigns.map((c, i) => (
              <CampaignCard
                key={c.addr}
                c={c}
                index={i}
                onClick={() => onSelect(c.addr)}
              />
            ))}
          </div>
        )}
      </div>

      <div>
        <div className="hdr" style={{ marginBottom: 14 }}>
          START A CAMPAIGN
        </div>
        <Panel>
          <label className="lbl">GOAL (ETH)</label>
          <input
            type="text"
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
            style={{ margin: "6px 0 12px" }}
          />
          <label className="lbl">FUNDING WINDOW (MINUTES, MIN 10)</label>
          <input
            type="text"
            value={fundingMins}
            onChange={(e) => setFundingMins(e.target.value)}
            style={{ margin: "6px 0 12px" }}
          />
          <label className="lbl">DELIVERY WINDOW (MINUTES)</label>
          <input
            type="text"
            value={deliveryMins}
            onChange={(e) => setDeliveryMins(e.target.value)}
            style={{ margin: "6px 0 12px" }}
          />
          <label className="lbl">DESCRIPTION</label>
          <textarea
            rows={3}
            value={desc}
            onChange={(e) => setDesc(e.target.value)}
            style={{ margin: "6px 0 12px" }}
          />

          <KeyRow
            label="REQUIRED BOND (20%)"
            value={`${bondPreview} ETH`}
            color="var(--amber)"
          />

          <button
            onClick={create}
            disabled={busy || !account}
            style={{ width: "100%", marginTop: 12 }}
          >
            CREATE CAMPAIGN + POST BOND
          </button>

          <div className="hint" style={{ marginTop: 10 }}>
            You must post 20% of the goal as a bond. It is returned if delivery is
            confirmed, or if the campaign fails or is vetoed. It is slashed into
            the mutual pool if you take the funds and delivery is never confirmed.
          </div>

          <ConnectHint verb="start a campaign" />
        </Panel>
      </div>
    </div>
  );
}

function CampaignCard({
  c,
  index,
  onClick,
}: {
  c: CampaignSummary;
  index: number;
  onClick: () => void;
}) {
  const pct = Math.min(100, (Number(c.raised) * 100) / Math.max(1, Number(c.goal)));
  return (
    <div
      className="panel card"
      onClick={onClick}
      style={
        {
          padding: 14,
          cursor: "pointer",
          borderLeft: `2px solid ${STAGE_COLOR[c.stage]}`,
          // caps the stagger so a long registry does not crawl in
          "--i": Math.min(index, 11),
        } as React.CSSProperties
      }
    >
      <div className="row" style={{ alignItems: "flex-start", marginBottom: 10 }}>
        <div style={{ fontSize: 13, fontWeight: 500, lineHeight: 1.35 }}>
          {c.desc}
        </div>
        <Pill stage={c.stage} />
      </div>
      <div className="track" style={{ height: 4, marginBottom: 8 }}>
        <Fill pct={pct} color={pct >= 100 ? "var(--ok)" : "var(--bar)"} />
      </div>
      <div className="row mono" style={{ fontSize: 11 }}>
        <span>
          {eth(c.raised)}
          <span style={{ color: "var(--faint)" }}> / {eth(c.goal)} ETH</span>
        </span>
        <span style={{ color: pct >= 100 ? "var(--ok)" : "var(--dim)" }}>
          {pct.toFixed(1)}%
        </span>
      </div>
      <div
        className="row mono"
        style={{ fontSize: 10, color: "var(--faint)", marginTop: 7 }}
      >
        <AddressLink addr={c.addr} />
        <span>{c.backers} backers</span>
      </div>
    </div>
  );
}
