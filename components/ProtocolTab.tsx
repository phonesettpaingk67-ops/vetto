"use client";

import { KeyRow, Panel } from "@/components/ui";
import { ETHERSCAN_BASE, PROTOCOL_CONSTANTS } from "@/lib/contracts";

type Chain = ReturnType<typeof import("@/lib/useChainData").useChainData>;

export default function ProtocolTab({ data }: { data: Chain }) {
  const { mutualAddr, factoryAddr, factoryWired } = data;

  return (
    <div className="grid2">
      <div>
        <div className="hdr" style={{ marginBottom: 14 }}>
          PROTOCOL CONSTANTS
        </div>
        <Panel>
          <div className="constgrid">
            {PROTOCOL_CONSTANTS.map(([label, value]) => (
              <KeyRow key={label} label={label} value={value} />
            ))}
          </div>
        </Panel>

        <div className="hint" style={{ marginTop: 12 }}>
          These mirror the constants compiled into the contracts. The veto and
          confirmation thresholds are weighted by pledge size, not by headcount,
          so influence tracks the amount actually at risk.
        </div>
      </div>

      <div>
        <div className="hdr" style={{ marginBottom: 14 }}>
          DEPLOYED CONTRACTS
        </div>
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

        <div className="hint" style={{ marginTop: 12 }}>
          Deployed on Sepolia and already wired together. The mutual accepts its
          factory once and permanently, so there is nothing left to configure.
        </div>
      </div>
    </div>
  );
}

function AddressRow({ label, addr }: { label: string; addr: string }) {
  return (
    <div style={{ padding: "9px 0", borderBottom: "1px solid var(--track)" }}>
      <div className="lbl" style={{ marginBottom: 5 }}>
        {label}
      </div>
      <a
        className="mono addr exlink"
        href={`${ETHERSCAN_BASE}/address/${addr}`}
        target="_blank"
        rel="noopener noreferrer"
      >
        {addr}
      </a>
    </div>
  );
}
