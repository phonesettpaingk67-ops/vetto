"use client";

import { useWallet, type TxBuilder } from "@/components/WalletProvider";
import {
  AddressLink,
  ConnectHint,
  DeadlineAt,
  Empty,
  KeyRow,
  Panel,
} from "@/components/ui";
import { MUTUAL_ABI, REJECT_THRESHOLD_BPS } from "@/lib/contracts";
import { clock, eth, nowSec } from "@/lib/format";
import type { ClaimData } from "@/lib/useChainData";

type Chain = ReturnType<typeof import("@/lib/useChainData").useChainData>;

export default function ClaimsTab({ data }: { data: Chain }) {
  const { account, busy, send } = useWallet();
  const { pool, claims, campaigns, mutualAddr, refresh, loading } = data;

  if (!pool) {
    return <Empty>{loading ? "READING CLAIMS FROM SEPOLIA…" : "CLAIMS UNAVAILABLE"}</Empty>;
  }

  // only campaigns you backed that reached DeliveryFailed can be claimed against
  const failed = campaigns.filter((c) => c.state === 8 && c.mine > 0n);

  const act = async (fn: TxBuilder, label: string) => {
    const ok = await send(fn, mutualAddr, MUTUAL_ABI, label);
    if (ok) await refresh();
  };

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
          <div className="cards">
            {claims.map((cl) => (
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
                onResolve={() =>
                  act((m) => m.resolveClaim(cl.id), "RESOLVE CLAIM")
                }
              />
            ))}
          </div>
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
                  <div className="mono" style={{ fontSize: 10, color: "var(--faint)" }}>
                    LOST {eth(c.mine)} ETH
                  </div>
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
  const objColor =
    objBps >= REJECT_THRESHOLD_BPS
      ? "var(--red)"
      : objBps >= 5000
        ? "var(--amber)"
        : "var(--dim)";
  const secs = cl.votingEnds - nowSec();
  const open = secs > 0 && !cl.resolved;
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
            CLAIM #{cl.id} ·{" "}
            {cl.resolved
              ? cl.approved
                ? "PAID"
                : "BLOCKED"
              : open
                ? "OBJECTION WINDOW"
                : "AWAITING RESOLVE"}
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

      <div className="lbl" style={{ marginTop: 12, marginBottom: 5 }}>
        SPLIT OF VOTES CAST
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <span
          className="mono"
          style={{ fontSize: 10, color: "var(--ok)", flex: "0 0 auto", whiteSpace: "nowrap" }}
        >
          {Math.round(forPct)}% FOR
        </span>
        <div style={{ flex: 1, height: 6, background: "var(--track)", display: "flex" }}>
          <div className="voteseg" style={{ width: `${forPct}%`, background: "var(--ok)" }} />
          <div
            className="voteseg"
            style={{ width: `${100 - forPct}%`, background: "var(--dim)" }}
          />
        </div>
        <span
          className="mono"
          style={{ fontSize: 10, color: "var(--dim)", flex: "0 0 auto", whiteSpace: "nowrap" }}
        >
          {Math.round(100 - forPct)}% OBJ
        </span>
      </div>

      <div
        className="mono"
        style={{ fontSize: 10, marginTop: 7, color: objColor, lineHeight: 1.5 }}
      >
        OBJECTION {Math.round(objBps / 100)}% OF TOTAL WEIGHT ·{" "}
        {REJECT_THRESHOLD_BPS / 100}% TO BLOCK
      </div>

      <div className="row" style={{ marginTop: 10, alignItems: "flex-start" }}>
        <div>
          <span
            className="mono num"
            style={{ fontSize: 11, color: open ? "var(--amber)" : "var(--faint)" }}
          >
            {open
              ? `${clock(secs)} TO OBJECT`
              : cl.resolved
                ? "SETTLED"
                : "VOTING CLOSED"}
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
