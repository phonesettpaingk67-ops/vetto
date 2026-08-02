"use client";

import { AddressLink, KeyRow, Panel } from "@/components/ui";
import { CONSTANT_GROUPS } from "@/lib/contracts";

type Chain = ReturnType<typeof import("@/lib/useChainData").useChainData>;

export default function ProtocolTab({ data }: { data: Chain }) {
  const { mutualAddr, factoryAddr, factoryWired } = data;

  return (
    <div className="panelgrid">
      {CONSTANT_GROUPS.map((group) => (
        <section key={group.title}>
          <div className="panelhead">{group.title}</div>
          <Panel>
            {group.rows.map(([label, value], i) => (
              <KeyRow
                key={label}
                label={label}
                value={value}
                last={i === group.rows.length - 1}
              />
            ))}
          </Panel>
        </section>
      ))}

      <section>
        <div className="panelhead">DEPLOYED CONTRACTS</div>
        <Panel>
          <AddressRow label="BackerProtectionMutual" addr={mutualAddr} />
          <AddressRow label="CampaignFactory" addr={factoryAddr} />
          <KeyRow
            label="FACTORY WIRED"
            value={factoryWired ? "YES" : "—"}
            color={factoryWired ? "var(--ok)" : undefined}
            last
          />
        </Panel>
      </section>

      <section className="wide">
        <div className="panelhead">HOW A CAMPAIGN RUNS</div>
        <Panel>
          <div className="prose">
            <p>
              <b>Funding.</b> Backers pledge until the deadline. A pledge can be
              pulled back at any point before the commitment lock, which falls in
              the last tenth of the funding window — so a campaign cannot be
              sniped out of its goal in the closing seconds. If the goal is
              missed, everyone refunds and the creator takes their bond back.
            </p>
            <p>
              <b>The veto window.</b> Once funding succeeds the money does not
              move on its own. The creator has to ask, and asking opens a window
              in which backers can object. If objections reach 33% of the raise
              by pledge size, the release is blocked permanently and every backer
              can refund. Nothing has left the contract at that point — the veto
              happens before the funds move, not after.
            </p>
            <p>
              <b>Delivery.</b> After a release the campaign enters its delivery
              period, and backers confirm as they receive what they were
              promised. Reaching 50% of the raise by weight marks it delivered
              and returns the creator&apos;s bond.
            </p>
            <p>
              <b>When delivery fails.</b> If the period ends without those
              confirmations, the bond is slashed into the mutual pool and backers
              who joined the mutual can file a claim against it. Compensation is
              partial by design — see the pool for the caps.
            </p>
          </div>
        </Panel>
      </section>

      <section>
        <div className="panelhead">READING THESE NUMBERS</div>
        <Panel>
          <div className="prose">
            <p>
              These mirror the constants compiled into the contracts, so the page
              cannot drift from what the chain actually enforces.
            </p>
            <p>
              The veto and confirmation thresholds are weighted by pledge size
              rather than by headcount, so influence tracks the amount actually
              at risk instead of the number of wallets.
            </p>
            <p>
              The reject threshold is measured against <b>total</b> member
              weight, not against the votes cast — members who never vote still
              count in the denominator, so silence works in the claimant&apos;s
              favour.
            </p>
            <p>
              The five-minute windows are deliberately short so a full lifecycle
              can be demonstrated in one sitting. A production deployment would
              use days.
            </p>
          </div>
        </Panel>
      </section>
    </div>
  );
}

function AddressRow({ label, addr }: { label: string; addr: string }) {
  return (
    <div style={{ padding: "9px 0", borderBottom: "1px solid var(--track)" }}>
      <div className="lbl" style={{ marginBottom: 5 }}>
        {label}
      </div>
      <span className="mono addr">
        <AddressLink addr={addr} full />
      </span>
    </div>
  );
}
