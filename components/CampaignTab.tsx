"use client";

import { useState } from "react";
import { parseEther } from "ethers";
import { useWallet, type TxBuilder } from "@/components/WalletProvider";
import ActivityFeed from "@/components/ActivityFeed";
import {
  ActionButton,
  AddressLink,
  ConnectHint,
  Countdown,
  DeadlineAt,
  Empty,
  Meter,
  Panel,
  Pill,
  Skeleton,
  StageRibbon,
} from "@/components/ui";
import { CAMPAIGN_ABI, TERMINAL, type Stage } from "@/lib/contracts";
import { bps, eth, nowSec } from "@/lib/format";

type Chain = ReturnType<typeof import("@/lib/useChainData").useChainData>;

export default function CampaignTab({
  data,
  onBack,
}: {
  data: Chain;
  onBack: () => void;
}) {
  const { account, busy, notify, send } = useWallet();
  const { summary, detail, refresh, watchExpiry } = data;
  const [amount, setAmount] = useState("0.006");

  // the list already holds everything needed to draw the page, so the view
  // renders from that and the detail-only fields fill in behind it
  const c = detail ?? summary;
  if (!c) {
    return <Empty>NO CAMPAIGN SELECTED — PICK ONE FROM CAMPAIGNS</Empty>;
  }

  const d = detail; // null until the per-campaign read lands
  const ready = !!d;
  const isCreator =
    !!account && c.creator.toLowerCase() === account.toLowerCase();
  const lockPassed = !!d && nowSec() >= d.commitmentLock;

  /**
   * Gating mirrors the contract: a disabled button would revert on-chain.
   * Each action lists its preconditions in order, and the first unmet one is
   * both the reason shown and the thing that disables the button — so the
   * explanation can never disagree with the button state.
   *
   * Until the detail lands, nothing is actionable: half these conditions are
   * unknown, and guessing could offer a button that reverts.
   */
  const signed = !!account;
  const gate = (...checks: [boolean, string][]): string | undefined => {
    if (busy) return "transaction pending";
    if (!ready) return "loading campaign detail";
    for (const [ok, why] of checks) if (!ok) return why;
    return undefined;
  };

  const whyBack = gate(
    [signed, "connect a wallet"],
    [c.state === 0, "only during funding"],
    [!isCreator, "creators cannot back"],
  );
  const whyPull = gate(
    [signed, "connect a wallet"],
    [c.state === 0, "only during funding"],
    [!lockPassed, "pledge lock closed"],
    [c.mine > 0n, "you have no pledge"],
  );
  const whyVeto = gate(
    [signed, "connect a wallet"],
    [c.state === 3, "only during the veto window"],
    [c.mine > 0n, "backers only"],
    [!d?.vetoed, "you already vetoed"],
  );
  const whyConfirm = gate(
    [signed, "connect a wallet"],
    [c.state === 6, "only while delivering"],
    [c.mine > 0n, "backers only"],
    [!d?.confirmed, "you already confirmed"],
  );
  const whyRefund = gate(
    [signed, "connect a wallet"],
    [c.state === 1 || c.state === 4, "only if failed or vetoed"],
    [c.mine > 0n, "you have no pledge"],
  );
  const whyRequest = gate(
    [signed, "connect a wallet"],
    [isCreator, "creator only"],
    [c.state === 2, "only once funding succeeds"],
  );
  const whyExecute = gate(
    [signed, "connect a wallet"],
    [isCreator, "creator only"],
    [c.state === 5, "only after the veto window"],
  );
  const whyReclaim = gate(
    [signed, "connect a wallet"],
    [isCreator, "creator only"],
    [!d?.bondSettled, "bond already settled"],
    [[7, 1, 4].includes(c.state), "only once delivered, failed or vetoed"],
  );
  const whySlash = gate(
    [signed, "connect a wallet"],
    [!d?.bondSettled, "bond already settled"],
    [c.state === 8, "only after delivery fails"],
  );

  const canVeto = !whyVeto;

  const call = async (fn: TxBuilder, label: string) => {
    const ok = await send(fn, c.addr, CAMPAIGN_ABI, label);
    if (ok) await refresh();
  };

  const back = async () => {
    let wei: bigint;
    try {
      wei = parseEther(amount || "0");
    } catch {
      notify("INVALID AMOUNT", true);
      return;
    }
    if (wei === 0n) {
      notify("AMOUNT MUST BE ABOVE ZERO", true);
      return;
    }
    const ok = await send(
      (x) => x.donate({ value: wei }),
      c.addr,
      CAMPAIGN_ABI,
      "BACK CAMPAIGN",
    );
    if (ok) await refresh();
  };

  // which ribbon slot is lit, and what the countdown is counting toward
  const slot: Stage = TERMINAL[c.stage] ?? c.stage;

  /**
   * Three shapes here, not one. A campaign is either counting toward a
   * deadline, waiting on the creator to act — where nothing expires and a
   * timer would be a lie — or finished.
   */
  let target = 0;
  let cdLabel = "SETTLED";
  let waitingText: string | null = "NOTHING FURTHER TO DO";
  let next = "—";
  let onExpiry = "terminal state";

  if (c.state === 0) {
    target = d?.fundingDeadline ?? 0;
    cdLabel = "FUNDING CLOSES IN";
    waitingText = null;
    next = "PendingRelease / Failed";
    onExpiry = "goal check";
  } else if (c.state === 2) {
    cdLabel = "AWAITING CREATOR REQUEST";
    waitingText = "NO TIMER — THE CREATOR MUST ASK TO WITHDRAW";
    next = "VetoWindow";
    onExpiry = "creator opens the veto window";
  } else if (c.state === 3) {
    target = d?.vetoEndsAt ?? 0;
    cdLabel = "VETO WINDOW CLOSES IN";
    waitingText = null;
    next = "ReadyToRelease";
    onExpiry = "release unlocks";
  } else if (c.state === 5) {
    cdLabel = "AWAITING CREATOR EXECUTION";
    waitingText = "NO TIMER — THE CREATOR MUST TAKE THE FUNDS";
    next = "Delivering";
    onExpiry = "delivery period starts";
  } else if (c.state === 6) {
    target = d?.deliveryDeadline ?? 0;
    cdLabel = "DELIVERY DEADLINE IN";
    waitingText = null;
    next = "DeliveryFailed";
    onExpiry = "claims open";
  }
  const urgent = c.state === 3;
  const pct = Math.min(100, (Number(c.raised) * 100) / Math.max(1, Number(c.goal)));

  return (
    <>
      <div style={{ marginBottom: 16 }}>
        <button className="backlink" onClick={onBack} style={{ marginBottom: 10 }}>
          ← ALL CAMPAIGNS
        </button>
        <div className="row" style={{ alignItems: "flex-start", flexWrap: "wrap", gap: 10 }}>
          <div style={{ minWidth: 0, flex: "1 1 240px" }}>
            <div
              className="mono addr"
              style={{
                fontSize: 10,
                letterSpacing: "0.16em",
                color: "var(--faint)",
                marginBottom: 6,
              }}
            >
              CONTRACT <AddressLink addr={c.addr} full />
            </div>
            <div style={{ fontSize: 22, fontWeight: 600, lineHeight: 1.2 }}>
              {c.desc}
            </div>
            <div
              className="mono"
              style={{ fontSize: 11, color: "var(--dim)", marginTop: 6 }}
            >
              CREATOR <AddressLink addr={c.creator} />
              {isCreator ? " (YOU)" : ""} · {c.backers} BACKERS
            </div>
          </div>
          <Pill stage={c.stage} />
        </div>
      </div>

      <Panel pad={false} style={{ marginBottom: 16 }}>
        <StageRibbon slot={slot} stage={c.stage} />

        <div
          className="cdrow"
          style={{
            display: "grid",
            gridTemplateColumns: "1fr auto",
            alignItems: "center",
            gap: 20,
            padding: "14px 18px 16px",
            borderTop: "1px solid var(--line)",
          }}
        >
          <div>
            <div
              className="mono"
              style={{
                fontSize: 10,
                letterSpacing: "0.18em",
                marginBottom: 4,
                color: urgent ? "var(--amber)" : "var(--dim)",
              }}
            >
              {cdLabel}
            </div>
            {!ready ? (
              <Skeleton w={190} h={38} />
            ) : waitingText ? (
              <div
                className="mono"
                style={{ fontSize: 13, color: "var(--ink2)", lineHeight: 1.5 }}
              >
                {waitingText}
              </div>
            ) : (
              <>
                <Countdown target={target} urgent={urgent} onExpire={watchExpiry} />
                <DeadlineAt ts={target} />
              </>
            )}
          </div>
          <div
            className="mono"
            style={{ textAlign: "right", fontSize: 10, lineHeight: 1.9, color: "var(--dim)" }}
          >
            <div>
              NEXT STATE <span style={{ color: "var(--ink2)" }}>{next}</span>
            </div>
            <div>
              ON EXPIRY <span style={{ color: "var(--ink2)" }}>{onExpiry}</span>
            </div>
          </div>
        </div>
      </Panel>

      <div
        className="mstack"
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(3,1fr)",
          gap: 1,
          background: "var(--line)",
          border: "1px solid var(--line)",
          marginBottom: 16,
        }}
      >
        <Meter
          label="FUNDING PROGRESS"
          value={String(pct)}
          target={`${pct.toFixed(1)}%`}
          fillColor={pct >= 100 ? "var(--ok)" : "var(--bar)"}
          caption={`${eth(c.raised)} / ${eth(c.goal)} ETH`}
        />
        <Meter
          label="VETO WEIGHT"
          labelColor="var(--amber)"
          value={String((d?.vetoBps ?? 0) / 100)}
          target={d ? `${bps(d.vetoBps)}% / 33%` : undefined}
          fillColor="var(--amber)"
          markAt={33}
          caption={
            !d
              ? "…"
              : d.vetoBps >= 3300
                ? "THRESHOLD MET — RELEASE BLOCKED"
                : `${(33 - d.vetoBps / 100).toFixed(1)}% MORE TO BLOCK`
          }
        />
        <Meter
          label="DELIVERY CONFIRMED"
          value={String((d?.confirmBps ?? 0) / 100)}
          target={d ? `${bps(d.confirmBps)}% / 50%` : undefined}
          fillColor="var(--cyan)"
          markAt={50}
          caption={
            !d
              ? "…"
              : d.confirmBps >= 5000
                ? "CONFIRMED — DELIVERED"
                : `${(50 - d.confirmBps / 100).toFixed(1)}% MORE TO CONFIRM`
          }
        />
      </div>

      <div
        className="panel row posrow"
        style={{ padding: "12px 16px", marginBottom: 16, flexWrap: "wrap" }}
      >
        <div style={{ display: "flex", alignItems: "baseline", gap: 12 }}>
          <span className="lbl">MY POSITION</span>
          <span className="mono num" style={{ fontSize: 22 }}>
            {eth(c.mine)}
            <span style={{ fontSize: 12, color: "var(--faint)" }}> ETH</span>
          </span>
        </div>
        <div
          className="mono"
          style={{ display: "flex", gap: 24, fontSize: 11, color: "var(--dim)", flexWrap: "wrap" }}
        >
          <span>
            CREATOR BOND{" "}
            {d ? (
              <span style={{ color: d.bondSettled ? "var(--faint)" : "var(--amber)" }}>
                {eth(d.bond)} ETH{d.bondSettled ? " (SETTLED)" : ""}
              </span>
            ) : (
              <Skeleton w={70} />
            )}
          </span>
          <span>
            PLEDGE LOCK{" "}
            {d ? (
              <span style={{ color: lockPassed ? "var(--amber)" : "var(--ok)" }}>
                {lockPassed ? "CLOSED" : "OPEN"}
              </span>
            ) : (
              <Skeleton w={40} />
            )}
          </span>
          <span>
            VETO CAST{" "}
            {d ? (
              <span style={{ color: "var(--ink2)" }}>{d.vetoed ? "YES" : "NO"}</span>
            ) : (
              <Skeleton w={24} />
            )}
          </span>
          <span>
            CONFIRMED{" "}
            {d ? (
              <span style={{ color: "var(--ink2)" }}>{d.confirmed ? "YES" : "NO"}</span>
            ) : (
              <Skeleton w={24} />
            )}
          </span>
        </div>
      </div>

      <Panel>
        <div className="row" style={{ marginBottom: 12 }}>
          <span className="lbl">ACTIONS</span>
          <span className="mono" style={{ fontSize: 10, color: "var(--faint)" }}>
            {isCreator ? "CREATOR VIEW" : "BACKER VIEW"}
          </span>
        </div>

        <button
          className={canVeto ? "vetopulse" : undefined}
          disabled={!canVeto}
          onClick={() => call((x) => x.vetoWithdrawal(), "VETO RELEASE")}
          style={{
            width: "100%",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "16px 18px",
            marginBottom: 10,
            ...(canVeto
              ? {
                  borderColor: "var(--red)",
                  color: "var(--redInk)",
                  background: "var(--redBg)",
                }
              : {}),
          }}
        >
          <span style={{ fontSize: 16, fontWeight: 600, letterSpacing: "0.16em" }}>
            VETO RELEASE
          </span>
          <span className="mono" style={{ fontSize: 11 }}>
            {canVeto
              ? `COMMITS ${eth(c.mine)} ETH OF WEIGHT · IRREVERSIBLE`
              : whyVeto?.toUpperCase()}
          </span>
        </button>

        <div
          className="astack"
          style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}
        >
          <div style={{ display: "flex", gap: 8, alignItems: "stretch" }}>
            <div className="amtwrap">
              <input
                type="text"
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.006"
                aria-label="Amount in ETH"
              />
              <span className="amtsuf">ETH</span>
            </div>
            <div style={{ flex: "1 1 0", minWidth: 0 }}>
              <ActionButton
                label="BACK CAMPAIGN"
                enabled={!whyBack}
                reason={whyBack}
                color="var(--ok)"
                onClick={back}
              />
            </div>
          </div>

          <ActionButton
            label="WITHDRAW MY PLEDGE"
            enabled={!whyPull}
            reason={whyPull}
            color="var(--amber)"
            onClick={() => call((x) => x.withdrawPledge(), "WITHDRAW PLEDGE")}
          />
          <ActionButton
            label="CONFIRM DELIVERY"
            enabled={!whyConfirm}
            reason={whyConfirm}
            color="var(--cyan)"
            onClick={() => call((x) => x.confirmDelivery(), "CONFIRM DELIVERY")}
          />
          <ActionButton
            label="CLAIM REFUND"
            enabled={!whyRefund}
            reason={whyRefund}
            color="var(--ink2)"
            onClick={() => call((x) => x.claimRefund(), "CLAIM REFUND")}
          />
          <ActionButton
            label="REQUEST WITHDRAWAL"
            enabled={!whyRequest}
            reason={whyRequest}
            color="var(--amber)"
            onClick={() => call((x) => x.requestWithdrawal(), "REQUEST WITHDRAWAL")}
          />
          <ActionButton
            label="EXECUTE WITHDRAWAL (96/3/1)"
            enabled={!whyExecute}
            reason={whyExecute}
            color="var(--ok)"
            onClick={() => call((x) => x.executeWithdrawal(), "EXECUTE WITHDRAWAL")}
          />
          <ActionButton
            label="RECLAIM MY BOND"
            enabled={!whyReclaim}
            reason={whyReclaim}
            color="var(--ok)"
            onClick={() => call((x) => x.reclaimBond(), "RECLAIM BOND")}
          />
          <ActionButton
            label="SLASH BOND INTO POOL"
            enabled={!whySlash}
            reason={whySlash}
            color="var(--red)"
            onClick={() => call((x) => x.slashBond(), "SLASH BOND")}
          />
        </div>

        <ConnectHint verb="back, veto or confirm" />
      </Panel>

      <div className="hdr" style={{ margin: "20px 0 12px" }}>
        CAMPAIGN ACTIVITY
      </div>
      <Panel>
        <ActivityFeed campaignAddrs={[c.addr]} limit={30} />
      </Panel>
    </>
  );
}
