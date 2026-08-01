"use client";

import { useEffect, useState } from "react";
import { WalletProvider, useWallet } from "@/components/WalletProvider";
import { ThemeToggle, Toast } from "@/components/ui";
import ProtocolTab from "@/components/ProtocolTab";
import CampaignsTab from "@/components/CampaignsTab";
import CampaignTab from "@/components/CampaignTab";
import PoolTab from "@/components/PoolTab";
import ClaimsTab from "@/components/ClaimsTab";
import { useChainData } from "@/lib/useChainData";
import { shortAddr } from "@/lib/format";

const PAGES = [
  ["protocol", "PROTOCOL"],
  ["campaigns", "CAMPAIGNS"],
  ["campaign", "CAMPAIGN"],
  ["pool", "POOL"],
  ["claims", "CLAIMS"],
] as const;

type PageKey = (typeof PAGES)[number][0];

export default function Page() {
  return (
    <WalletProvider>
      <App />
    </WalletProvider>
  );
}

function App() {
  const { account, networkLabel, toast, connect, busy } = useWallet();
  const data = useChainData();
  const [page, setPage] = useState<PageKey>("protocol");
  const [selected, setSelected] = useState<number | null>(null);

  // CSS holds the interface still while a transaction is in flight
  useEffect(() => {
    document.body.dataset.busy = busy ? "true" : "false";
  }, [busy]);

  const openCampaign = (index: number) => {
    setSelected(index);
    setPage("campaign");
  };

  return (
    <>
      <div className="topbar">
        <div className="brand">
          <svg width="38" height="38" viewBox="0 0 96 96" aria-hidden="true">
            <path
              d="M48 16 L76 26 v24 c0 17-11 26-28 32-17-6-28-15-28-32V26z"
              fill="none"
              stroke="var(--amber)"
              strokeWidth="6"
              strokeLinejoin="round"
            />
            <path
              d="M36 40 L48 64 L60 40"
              fill="none"
              stroke="var(--ink)"
              strokeWidth="7"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <span className="brand-txt">
            <span className="brand-name">VETTO</span>
            <span className="brand-sub">BACKER PROTECTION</span>
          </span>
        </div>

        <div className="nav">
          {PAGES.map(([key, label]) => (
            <button
              key={key}
              className={page === key ? "on" : ""}
              onClick={() => setPage(key)}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="tb-right">
          <span className="mono" id="netLabel" style={{ fontSize: 10, color: "var(--dim)" }}>
            {networkLabel}
          </span>
          <ThemeToggle />
          <button onClick={connect} style={{ fontSize: 11, padding: "7px 12px" }}>
            {account ? shortAddr(account) : "CONNECT WALLET"}
          </button>
        </div>
      </div>

      <div className="wrap">
        {/* keyed so switching tabs replays the entrance animation */}
        <div className="tabpanel" key={page}>
          {page === "protocol" && <ProtocolTab data={data} />}
          {page === "campaigns" && <CampaignsTab data={data} onSelect={openCampaign} />}
          {page === "campaign" && <CampaignTab data={data} selected={selected} />}
          {page === "pool" && <PoolTab data={data} />}
          {page === "claims" && <ClaimsTab data={data} />}
        </div>
      </div>

      {toast && <Toast text={toast.text} error={toast.error} />}
    </>
  );
}
