"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { BrowserProvider, Contract, type Eip1193Provider } from "ethers";
import {
  CAMPAIGN_ABI,
  CHAIN_NAMES,
  FACTORY_ABI,
  MUTUAL_ABI,
} from "@/lib/contracts";
import { errMsg } from "@/lib/format";

declare global {
  interface Window {
    ethereum?: Eip1193Provider & {
      on?: (event: string, handler: (...args: unknown[]) => void) => void;
      removeListener?: (
        event: string,
        handler: (...args: unknown[]) => void,
      ) => void;
    };
  }
}

type Toast = { text: string; error: boolean } | null;

/** Minimal shape of a sent transaction — enough to report and await it. */
export interface SentTx {
  hash: string;
  wait: () => Promise<unknown>;
}

/**
 * A contract whose methods are looked up by name at runtime from the ABI.
 * ethers builds these dynamically, so they are not on Contract's static type.
 */
export type CallableContract = Contract & {
  [method: string]: (...args: unknown[]) => Promise<SentTx>;
};

export type TxBuilder = (contract: CallableContract) => Promise<SentTx>;

interface WalletState {
  account: string | null;
  chainId: number | null;
  networkLabel: string;
  provider: BrowserProvider | null;
  busy: boolean;
  toast: Toast;
  connect: () => Promise<void>;
  notify: (text: string, error?: boolean) => void;
  /** Read-only contract handle. */
  read: (addr: string, abi: string[]) => Contract | null;
  /** Signer-backed handle plus the transaction lifecycle. */
  send: (build: TxBuilder, addr: string, abi: string[], label: string) => Promise<boolean>;
}

const Ctx = createContext<WalletState | null>(null);

export function useWallet(): WalletState {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useWallet must be used inside <WalletProvider>");
  return ctx;
}

export function WalletProvider({ children }: { children: ReactNode }) {
  const [account, setAccount] = useState<string | null>(null);
  const [chainId, setChainId] = useState<number | null>(null);
  const [provider, setProvider] = useState<BrowserProvider | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<Toast>(null);

  const notify = useCallback((text: string, error = false) => {
    setToast({ text, error });
  }, []);

  // auto-dismiss
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.error ? 7000 : 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const connect = useCallback(async () => {
    if (typeof window === "undefined" || !window.ethereum) {
      notify("NO WALLET FOUND — INSTALL METAMASK", true);
      return;
    }
    try {
      const p = new BrowserProvider(window.ethereum);
      await p.send("eth_requestAccounts", []);
      const signer = await p.getSigner();
      const addr = await signer.getAddress();
      const net = await p.getNetwork();

      setProvider(p);
      setAccount(addr);
      setChainId(Number(net.chainId));
      notify(`CONNECTED ${addr.slice(0, 6)}…${addr.slice(-4)}`);
    } catch (e) {
      notify(errMsg(e), true);
    }
  }, [notify]);

  // reload on account or chain change — simplest correct behaviour
  useEffect(() => {
    const eth = typeof window !== "undefined" ? window.ethereum : undefined;
    if (!eth?.on) return;
    const reload = () => window.location.reload();
    eth.on("accountsChanged", reload);
    eth.on("chainChanged", reload);
    return () => {
      eth.removeListener?.("accountsChanged", reload);
      eth.removeListener?.("chainChanged", reload);
    };
  }, []);

  const read = useCallback(
    (addr: string, abi: string[]) => {
      if (!provider || !addr) return null;
      return new Contract(addr, abi, provider);
    },
    [provider],
  );

  const send = useCallback(
    async (build: TxBuilder, addr: string, abi: string[], label: string) => {
      if (busy) return false;
      if (!provider) {
        notify("CONNECT WALLET FIRST", true);
        return false;
      }
      setBusy(true);
      try {
        notify(`${label} — CONFIRM IN WALLET`);
        const signer = await provider.getSigner();
        const c = new Contract(addr, abi, signer) as CallableContract;
        const tx = await build(c);
        notify(`${label} — MINING ${tx.hash.slice(0, 10)}…`);
        await tx.wait();
        notify(`${label} — CONFIRMED`);
        return true;
      } catch (e) {
        notify(errMsg(e), true);
        return false;
      } finally {
        setBusy(false);
      }
    },
    [busy, provider, notify],
  );

  const value = useMemo<WalletState>(
    () => ({
      account,
      chainId,
      networkLabel: chainId
        ? (CHAIN_NAMES[chainId] ?? `CHAIN ${chainId}`)
        : "NOT CONNECTED",
      provider,
      busy,
      toast,
      connect,
      notify,
      read,
      send,
    }),
    [account, chainId, provider, busy, toast, connect, notify, read, send],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export { CAMPAIGN_ABI, FACTORY_ABI, MUTUAL_ABI };
