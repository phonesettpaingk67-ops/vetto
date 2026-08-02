"use client";

import { useWallet, type TxBuilder } from "@/components/WalletProvider";
import {
  AddressLink,
  ConnectHint,
  DeadlineAt,
  Empty,
  Fill,
  KeyRow,
  Panel,
} from "@/components/ui";
import { MUTUAL_ABI, REJECT_THRESHOLD_BPS } from "@/lib/contracts";
import { clock, eth, nowSec } from "@/lib/format";
import type { ClaimData } from "@/lib/useChainData";

type Chain = ReturnType<typeof import("@/lib/useChainData").useChainData>;

export default function ClaimsTab({ data }: { data: Chain }) {
  const { account, busy, send } = useWallet();
  const { pool, claims, campaigns, mutualAddr, refresh, loading, remaining } = data;

  if (!pool) {
    return <Empty>{loading ? "READING CLAIMS FROM SEPOLIA…" : "CLAIMS UNAVAILABLE"}</Empty>;
  }

  // only campaigns you backed that reached DeliveryFailed can be claimed against
  const failed = campaigns.filter((c) => c.state === 8 && c.mine > 0n);

  const act = async (fn: TxBuilder, label: string) => {
    const ok = await send(fn, mutualAddr, MUTUAL_ABI, label);
    if (ok) await refresh();
  };

  // your own claims lead; the rest keep their reverse-chronological order
  const isMine = (cl: ClaimData) =>
    !!account && cl.claimant.toLowerCase() === account.toLowerCase();
  const mine = claims.filter(isMine);
  const others = claims.filter((cl) => !isMine(cl));

  const render = (cl: ClaimData) => (
    <ClaimCard
      key={cl.id}
      cl={cl}
      account={account}
      myWeight={pool.myWeight}
      totalWeight={pool.totalWeight}
      busy={busy}
      onVote={(approve) =>
        act((m) => m.voteOnClaim(cl.id, approve), "VOTE ON CLAIM")
      }
      onResolve={() => act((m) => m.resolveClaim(cl.id), "RESOLVE CLAIM")}
    />
  );

  return (
    <div className="grid2">
      <div>
        <div className="row" style={{ marginBottom: 14 }}>
          <span className="hdr">CLAIMS DOCKET</span>
          <span className="mono" style={{ fontSize: 10, color: "var(--faint)" }}>
            {claims.length} TOTAL
          </span>
        </div>

        {claims.length === 0 ? (
          <Empty>NO CLAIMS FILED</Empty>
        ) : (
          <>
            {mine.length > 0 && (
              <>
                <div className="panelhead">YOUR CLAIMS</div>
                <div className="cards" style={{ marginBottom: 22 }}>
                  {mine.map(render)}
                </div>
                <div className="panelhead">ALL CLAIMS</div>
              </>
            )}
            <div className="cards">{others.map(render)}</div>
          </>
        )}
      </div>

      <div>
        <div className="hdr" style={{ marginBottom: 14 }}>
          FILE A CLAIM
        </div>
        <Panel>
          <div className="hint" style={{ marginBottom: 14 }}>
            You can file once per campaign, only if you backed it, only after its
            delivery deadline passed unconfirmed, and only if you are already a
            pool member.
          </div>

          {failed.length === 0 ? (
            <div className="hint">
              {account
                ? "No campaigns of yours are in DeliveryFailed."
                : "Claimable campaigns are per-backer, so they show once a wallet is connected."}
            </div>
          ) : (
            failed.map((c) => (
              <div
                key={c.addr}
                className="row"
                style={{ padding: "9px 0", borderBottom: "1px solid var(--track)" }}
              >
                <div style={{ minWidth: 0 }}>
                  <div
                    style={{
                      fontSize: 12,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {c.desc}
                  </div>
                  <Recoverable
                    lost={c.mine}
                    maxClaim={pool.maxClaim}
                    campaignLeft={remaining[c.addr]}
                  />
                </div>
                <button
                  onClick={() => act((m) => m.fileClaim(c.addr), "FILE CLAIM")}
                  disabled={busy}
                  style={{
                    flex: "0 0 auto",
                    padding: "6px 10px",
                    fontSize: 10,
                    borderColor: "var(--red)",
                    color: "var(--red)",
                  }}
                >
                  {busy ? "PENDING" : "FILE"}
                </button>
              </div>
            ))
          )}

          <div style={{ marginTop: 16 }}>
            <KeyRow label="REJECT THRESHOLD" value="67% OF MEMBER WEIGHT" />
            <KeyRow label="MY WEIGHT" value={`${eth(pool.myWeight)} ETH`} last />
          </div>

          <ConnectHint verb="file or vote on a claim" />
        </Panel>
      </div>
    </div>
  );
}

/**
 * What filing would actually pay. fileClaim() takes the smallest of the loss,
 * the per-claimant cap and what is left of the campaign's allowance, so the
 * shortfall is worth seeing before the wallet opens rather than after.
 */
function Recoverable({
  lost,
  maxClaim,
  campaignLeft,
}: {
  lost: bigint;
  maxClaim: bigint;
  campaignLeft?: bigint;
}) {
  const limit = campaignLeft === undefined ? maxClaim : min(maxClaim, campaignLeft);
  const payable = min(lost, limit);
  const short = payable < lost;

  return (
    <div
      className="mono"
      style={{ fontSize: 10, color: short ? "var(--amber)" : "var(--faint)", lineHeight: 1.6 }}
    >
      YOU LOST {eth(lost)} ETH
      {short ? ` · MAXIMUM RECOVERABLE ${eth(payable)} ETH` : " · RECOVERABLE IN FULL"}
    </div>
  );
}

const min = (a: bigint, b: bigint) => (a < b ? a : b);

function ClaimCard({
  cl,
  account,
  myWeight,
  totalWeight,
  busy,
  onVote,
  onResolve,
}: {
  cl: ClaimData;
  account: string | null;
  myWeight: bigint;
  totalWeight: bigint;
  busy: boolean;
  onVote: (approve: boolean) => void;
  onResolve: () => void;
}) {
  const total = Number(cl.approve) + Number(cl.reject);
  const forPct = total ? (Number(cl.approve) * 100) / total : 0;

  /**
   * What actually blocks a claim. The contract compares rejectWeight against
   * total member weight, so members who never vote still count in the
   * denominator and silence works in the claimant's favour. Computed in bps
   * the same way the contract does it, rather than through float division.
   */
  const objBps =
    totalWeight > 0n ? Number((cl.reject * 10_000n) / totalWeight) : 0;
  const objPct = objBps / 100;
  const threshold = REJECT_THRESHOLD_BPS / 100;
  const blocked = objBps >= REJECT_THRESHOLD_BPS;
  const objColor = blocked
    ? "var(--red)"
    : objBps >= 5000
      ? "var(--amber)"
      : "var(--dim)";

  const meterCaption = blocked
    ? "THRESHOLD MET — CLAIM BLOCKED"
    : `${(threshold - objPct).toFixed(1)}% MORE OF TOTAL WEIGHT WOULD BLOCK IT`;

  // the split among voters is a footnote, not the thing that decides anything
  const votesCaption =
    total === 0
      ? "NO VOTES CAST YET"
      : `VOTES CAST · ${Math.round(forPct)}% FOR · ${Math.round(100 - forPct)}% OBJECT`;

  // reads as the reason for the status in the header, so it does not repeat it
  const outcome = !cl.resolved
    ? null
    : cl.approved
      ? "OBJECTION STAYED UNDER THE THRESHOLD"
      : blocked
        ? "OBJECTION REACHED THE THRESHOLD"
        : "THE CAMPAIGN CAP LEFT NOTHING TO PAY";

  const secs = cl.votingEnds - nowSec();
  const open = secs > 0 && !cl.resolved;

  const status = cl.resolved
    ? cl.approved
      ? "PAID"
      : blocked
        ? "BLOCKED"
        : "NOT PAID"
    : open
      ? "OBJECTION WINDOW"
      : "AWAITING RESOLVE";
  const canVote =
    open &&
    !cl.voted &&
    myWeight > 0n &&
    !!account &&
    cl.claimant.toLowerCase() !== account.toLowerCase();
  // resolving is permissionless on-chain, but still needs a signer
  const canResolve = secs <= 0 && !cl.resolved && !!account;

  return (
    <div className="panel" style={{ padding: 14 }}>
      <div className="row" style={{ alignItems: "flex-start" }}>
        <div>
          <div className="mono" style={{ fontSize: 10, color: "var(--faint)", marginBottom: 5 }}>
            CLAIM #{cl.id} · {status}
          </div>
          <div className="mono" style={{ fontSize: 11 }}>
            <AddressLink addr={cl.claimant} /> vs <AddressLink addr={cl.campaign} />
          </div>
        </div>
        <div style={{ textAlign: "right" }}>
          <div className="mono num" style={{ fontSize: 20 }}>
            {eth(cl.amount)}
          </div>
          <div className="lbl">ETH CLAIMED</div>
        </div>
      </div>

      {/*
        The meter shows the only quantity that decides the claim: objection
        weight against total member weight, marked at the threshold. The
        split among voters sits underneath as a footnote, because a lone
        objection is 100% of votes cast while being nowhere near blocking.
      */}
      <div className="row" style={{ marginTop: 14, marginBottom: 7 }}>
        <span className="lbl" style={{ color: objColor }}>
          OBJECTION WEIGHT
        </span>
        <span className="mono" style={{ fontSize: 11, color: objColor }}>
          {objPct.toFixed(1)}% / {threshold}%
        </span>
      </div>
      <div className="track">
        <Fill pct={Math.min(100, objPct)} color={objColor} />
        <div
          className="mark"
          style={{ left: `${threshold}%`, background: objColor, color: objColor }}
        />
      </div>
      {/* only worth saying while the outcome is still in play */}
      {!cl.resolved && (
        <div className="mono" style={{ fontSize: 10, color: "var(--dim)", marginTop: 7 }}>
          {meterCaption}
        </div>
      )}
      <div className="mono" style={{ fontSize: 10, color: "var(--faint)", marginTop: 4 }}>
        {votesCaption}
      </div>

      <div className="row" style={{ marginTop: 10, alignItems: "flex-start" }}>
        <div>
          <span
            className="mono num"
            style={{
              fontSize: 11,
              color: open ? "var(--amber)" : "var(--faint)",
              lineHeight: 1.5,
            }}
          >
            {open
              ? `${clock(secs)} TO OBJECT`
              : (outcome ?? "VOTING CLOSED — AWAITING RESOLVE")}
          </span>
          {open && <DeadlineAt ts={cl.votingEnds} />}
        </div>
        <div style={{ display: "flex", gap: 6 }}>
          {canVote && (
            <>
              <button
                onClick={() => onVote(true)}
                disabled={busy}
                style={{ padding: "5px 10px", fontSize: 10, borderColor: "var(--ok)", color: "var(--ok)" }}
              >
                SUPPORT
              </button>
              <button
                onClick={() => onVote(false)}
                disabled={busy}
                style={{ padding: "5px 10px", fontSize: 10 }}
              >
                OBJECT
              </button>
            </>
          )}
          {canResolve && (
            <button
              onClick={onResolve}
              disabled={busy}
              style={{ padding: "5px 10px", fontSize: 10, borderColor: "var(--amber)", color: "var(--amber)" }}
            >
              RESOLVE
            </button>
          )}
          {cl.voted && (
            <span className="mono" style={{ fontSize: 10, color: "var(--amber)" }}>
              YOU VOTED
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
