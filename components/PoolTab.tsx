"use client";

import { useEffect, useState } from "react";
import { useWallet, type TxBuilder } from "@/components/WalletProvider";
import { AddressLink, ConnectHint, Empty, KeyRow, Panel } from "@/components/ui";
import { MUTUAL_ABI } from "@/lib/contracts";
import { fetchPoolSources, type PoolSources as PoolSourceData } from "@/lib/activity";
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

        <div className="panelhead" style={{ margin: "20px 0 10px" }}>
          WHERE THE MONEY CAME FROM
        </div>
        <PoolSources campaigns={campaigns} mutualAddr={mutualAddr} />

        <div className="panelhead" style={{ margin: "20px 0 10px" }}>
          HOW THE POOL WORKS
        </div>
        <Panel>
          <div className="prose">
            <p>
              Nobody buys into this pool. It fills from two places only: the 3%
              levy taken from every campaign that releases its funds, and the
              bonds of creators who took the money and never delivered. That
              second source means the people who caused the losses are partly
              paying for them.
            </p>
            <p>
              Because the pool is small and shared, compensation is capped rather
              than complete. One claimant can take at most{" "}
              <b>20% of the balance</b>, and all claims against a single campaign
              at most <b>30%</b> between them. A large failure therefore cannot
              drain the pool and leave the next set of backers with nothing.
              Expect partial recovery, not a refund.
            </p>
            <p>
              <b>Membership</b> is earned by having backed something. Registering
              a campaign you funded turns your pledge into voting weight, which
              is what lets you claim and, just as importantly, vote on everyone
              else&apos;s claims. Claims pass unless 67% of total member weight
              objects, so the burden sits on the membership to block a bad claim
              rather than on an honest backer to argue for their own payout.
            </p>
          </div>
        </Panel>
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

/**
 * Splits the pool's lifetime inflow into levies and slashed bonds. Neither is
 * stored on-chain separately — both arrive through receiveLevy — so the split
 * is reconstructed from the campaign-side events. See fetchPoolSources.
 */
function PoolSources({
  campaigns,
  mutualAddr,
}: {
  campaigns: { addr: string }[];
  mutualAddr: string;
}) {
  const [src, setSrc] = useState<PoolSourceData | null>(null);
  const [failed, setFailed] = useState(false);

  const addrKey = campaigns.map((c) => c.addr).join(",");

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const out = await fetchPoolSources(
          addrKey ? addrKey.split(",") : [],
          mutualAddr,
        );
        if (live) setSrc(out);
      } catch {
        if (live) setFailed(true);
      }
    })();
    return () => {
      live = false;
    };
  }, [addrKey, mutualAddr]);

  if (failed) {
    return (
      <Panel>
        <div className="hint">Could not read the pool&apos;s inflow history.</div>
      </Panel>
    );
  }
  if (!src) {
    return (
      <Panel>
        <div className="hint">Reading inflow history from Sepolia…</div>
      </Panel>
    );
  }

  const total = src.levies + src.slashed;
  const pct = (v: bigint) =>
    total > 0n ? Number((v * 10_000n) / total) / 100 : 0;
  // the two campaign-side sums should account for everything the mutual saw
  const reconciles = total === src.received;

  return (
    <Panel>
      <div className="row" style={{ marginBottom: 9 }}>
        <span className="lbl">LIFETIME INFLOW</span>
        <span className="mono" style={{ fontSize: 11, color: "var(--ink2)" }}>
          {eth(total)} ETH
        </span>
      </div>

      <div className="srcbar">
        <div style={{ width: `${pct(src.levies)}%`, background: "var(--ok)" }} />
        <div style={{ width: `${pct(src.slashed)}%`, background: "var(--red)" }} />
      </div>

      <div style={{ marginTop: 12 }}>
        <KeyRow
          label={`LEVIES ON RELEASES (${pct(src.levies).toFixed(0)}%)`}
          value={`${eth(src.levies)} ETH`}
          color="var(--ok)"
        />
        <KeyRow
          label={`SLASHED BONDS (${pct(src.slashed).toFixed(0)}%)`}
          value={`${eth(src.slashed)} ETH`}
          color="var(--red)"
          last
        />
      </div>

      {!reconciles && (
        <div className="hint" style={{ marginTop: 10 }}>
          Note: the mutual recorded {eth(src.received)} ETH received, which does
          not match the campaign-side total. Some history is likely outside the
          block range searched.
        </div>
      )}
    </Panel>
  );
}
