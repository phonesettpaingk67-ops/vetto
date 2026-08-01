"use client";

import { useWallet, type TxBuilder } from "@/components/WalletProvider";
import { AddressLink, ConnectHint, Empty, KeyRow, Panel } from "@/components/ui";
import { MUTUAL_ABI } from "@/lib/contracts";
import { eth } from "@/lib/format";

type Chain = ReturnType<typeof import("@/lib/useChainData").useChainData>;

export default function PoolTab({ data }: { data: Chain }) {
  const { account, busy, send } = useWallet();
  const { pool, campaigns, mutualAddr, refresh, loading } = data;

  if (!pool) {
    return <Empty>{loading ? "READING POOL FROM SEPOLIA…" : "POOL UNAVAILABLE"}</Empty>;
  }

  const myShare = Number(pool.totalWeight)
    ? (Number(pool.myWeight) * 100) / Number(pool.totalWeight)
    : 0;

  // you can only register a campaign you actually backed, and not your own
  const eligible = campaigns.filter(
    (c) =>
      c.mine > 0n &&
      !!account &&
      c.creator.toLowerCase() !== account.toLowerCase(),
  );

  const act = async (fn: TxBuilder, label: string) => {
    const ok = await send(fn, mutualAddr, MUTUAL_ABI, label);
    if (ok) await refresh();
  };

  return (
    <div className="grid2">
      <div>
        <div className="hdr" style={{ marginBottom: 14 }}>
          MUTUAL INSURANCE POOL
        </div>
        <Panel>
          <div className="lbl">POOL BALANCE</div>
          <div className="big" style={{ margin: "6px 0 18px" }}>
            {eth(pool.balance)}
            <span style={{ fontSize: 14, color: "var(--faint)" }}> ETH</span>
          </div>

          <div
            className="mstack"
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(3, minmax(0,1fr))",
              gap: 1,
              background: "var(--line)",
              border: "1px solid var(--line)",
            }}
          >
            <div style={{ background: "var(--bg)", padding: "10px 12px" }}>
              <div className="lbl">CAP PER CLAIMANT (20%)</div>
              <div className="mono num" style={{ fontSize: 14, marginTop: 4 }}>
                {eth(pool.maxClaim)} ETH
              </div>
            </div>
            <div style={{ background: "var(--bg)", padding: "10px 12px" }}>
              <div className="lbl">CAP PER CAMPAIGN (30%)</div>
              <div className="mono num" style={{ fontSize: 14, marginTop: 4 }}>
                {eth(pool.campaignCap)} ETH
              </div>
            </div>
            <div style={{ background: "var(--bg)", padding: "10px 12px" }}>
              <div className="lbl">LIFETIME PAID OUT</div>
              <div className="mono num" style={{ fontSize: 14, marginTop: 4 }}>
                {eth(pool.paidOut)} ETH
              </div>
            </div>
          </div>

          <div style={{ marginTop: 14 }}>
            <KeyRow label="TOTAL MEMBER WEIGHT" value={`${eth(pool.totalWeight)} ETH`} />
            <KeyRow label="MY MEMBER WEIGHT" value={`${eth(pool.myWeight)} ETH`} />
            <KeyRow label="MY VOTING SHARE" value={`${myShare.toFixed(2)}%`} />
            <KeyRow
              label="PENDING PAYOUT"
              value={`${eth(pool.pending)} ETH`}
              color={pool.pending > 0n ? "var(--ok)" : undefined}
              last
            />
          </div>

          {pool.pending > 0n && (
            <button
              onClick={() => act((c) => c.withdrawPayout(), "WITHDRAW PAYOUT")}
              disabled={busy}
              style={{
                width: "100%",
                marginTop: 14,
                borderColor: "var(--ok)",
                color: "var(--ok)",
              }}
            >
              {busy ? "TRANSACTION PENDING" : `WITHDRAW ${eth(pool.pending)} ETH PAYOUT`}
            </button>
          )}
        </Panel>

        <div className="hint" style={{ marginTop: 12 }}>
          The pool is funded only by the 3% levy on successful campaigns and by
          slashed creator bonds. A single claim is capped at 20% of the balance
          and one campaign at 30%, so compensation is partial by design.
        </div>
      </div>

      <div>
        <div className="hdr" style={{ marginBottom: 14 }}>
          MEMBERSHIP
        </div>
        <Panel>
          <div className="hint" style={{ marginBottom: 14 }}>
            Membership is earned, not bought. Register a campaign you backed and
            your contribution becomes your voting weight.
          </div>

          {eligible.length === 0 ? (
            <div className="hint">
              {account
                ? "You have no backed campaigns to register yet."
                : "Membership is per-backer, so it shows once a wallet is connected."}
            </div>
          ) : (
            eligible.map((c) => (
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
                    {eth(c.mine)} ETH · <AddressLink addr={c.addr} />
                  </div>
                </div>
                <button
                  onClick={() => act((m) => m.joinMutual(c.addr), "JOIN MUTUAL")}
                  disabled={busy}
                  style={{ flex: "0 0 auto", padding: "6px 10px", fontSize: 10 }}
                >
                  {busy ? "PENDING" : "JOIN"}
                </button>
              </div>
            ))
          )}

          <ConnectHint verb="join the mutual" />
        </Panel>
      </div>
    </div>
  );
}
