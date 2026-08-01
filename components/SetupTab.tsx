"use client";

import { isAddress, ZeroAddress } from "ethers";
import { useWallet } from "@/components/WalletProvider";
import { KeyRow, Panel } from "@/components/ui";
import { MUTUAL_ABI, PROTOCOL_CONSTANTS } from "@/lib/contracts";
import { shortAddr } from "@/lib/format";


type Chain = ReturnType<typeof import("@/lib/useChainData").useChainData>;

export default function SetupTab({ data }: { data: Chain }) {
  const { account, connect, busy, notify, send } = useWallet();
  const {
    mutualAddr, setMutualAddr,
    factoryAddr, setFactoryAddr,
    pool, refresh, factoryWired, isOwner,
  } = data;

  const load = async () => {
    if (!isAddress(mutualAddr) || !isAddress(factoryAddr)) {
      notify("BOTH ADDRESSES MUST BE VALID", true);
      return;
    }
    if (!account) await connect();
    else await refresh();
    notify("CONTRACTS LOADED");
  };

  const wire = async () => {
    const ok = await send(
      (c) => c.setFactory(factoryAddr),
      mutualAddr,
      MUTUAL_ABI,
      "SET FACTORY",
    );
    if (ok) await refresh();
  };

  return (
    <div className="grid2">
      <div>
        <div className="hdr" style={{ marginBottom: 14 }}>
          CONTRACT WIRING
        </div>
        <Panel>
          <label className="lbl">MUTUAL ADDRESS (BackerProtectionMutual)</label>
          <input
            type="text"
            value={mutualAddr}
            onChange={(e) => setMutualAddr(e.target.value.trim())}
            placeholder="0x…"
            style={{ margin: "6px 0 14px" }}
          />
          <label className="lbl">FACTORY ADDRESS (CampaignFactory)</label>
          <input
            type="text"
            value={factoryAddr}
            onChange={(e) => setFactoryAddr(e.target.value.trim())}
            placeholder="0x…"
            style={{ margin: "6px 0 14px" }}
          />
          <div style={{ display: "flex", gap: 8 }}>
            <button onClick={load} style={{ flex: 1 }}>
              LOAD CONTRACTS
            </button>
            <button
              onClick={wire}
              disabled={!isOwner || factoryWired || busy}
              style={{ flex: 1 }}
            >
              {factoryWired ? "FACTORY ALREADY WIRED" : "CALL setFactory()"}
            </button>
          </div>

          {pool ? (
            <div style={{ marginTop: 14 }}>
              <KeyRow
                label="MUTUAL OWNER"
                value={`${shortAddr(pool.owner)}${isOwner ? " (YOU)" : ""}`}
              />
              <KeyRow
                label="WIRED FACTORY"
                value={pool.factory !== ZeroAddress ? shortAddr(pool.factory) : "NOT SET"}
              />
            </div>
          ) : (
            <div className="hint" style={{ marginTop: 12 }}>
              Paste both addresses and press LOAD CONTRACTS.
            </div>
          )}
        </Panel>

        <div className="hint" style={{ marginTop: 12 }}>
          Deploy order: BackerProtectionMutual → CampaignFactory(mutual, treasury)
          → setFactory(factory).
          <br />
          setFactory can only be called once, by the account that deployed the Mutual.
        </div>
      </div>

      <div>
        <div className="hdr" style={{ marginBottom: 14 }}>
          PROTOCOL CONSTANTS
        </div>
        <Panel>
          {PROTOCOL_CONSTANTS.map(([label, value], i) => (
            <KeyRow
              key={label}
              label={label}
              value={value}
              last={i === PROTOCOL_CONSTANTS.length - 1}
            />
          ))}
        </Panel>
      </div>
    </div>
  );
}
