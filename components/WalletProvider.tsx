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
import {
  BrowserProvider,
  Contract,
  JsonRpcProvider,
  type Eip1193Provider,
} from "ethers";
import {
  CAMPAIGN_ABI,
  CHAIN_NAMES,
  FACTORY_ABI,
  FALLBACK_RPC,
  MUTUAL_ABI,
  SEPOLIA_CHAIN_ID,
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

type Toast = { text: string; error: boolean; hash?: string } | null;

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
  /** Public Sepolia endpoint, available before any wallet connects. */
  fallback: JsonRpcProvider | null;
  /** Whatever can currently serve reads — the wallet if present, else the fallback. */
  reader: BrowserProvider | JsonRpcProvider | null;
  busy: boolean;
  toast: Toast;
  connect: () => Promise<void>;
  notify: (text: string, error?: boolean, hash?: string) => void;
  /** Read-only contract handle. Works with or without a wallet. */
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
  const [fallback, setFallback] = useState<JsonRpcProvider | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<Toast>(null);

  /**
   * Built on mount rather than at module scope so it never runs during SSR.
   * `staticNetwork` skips the chain-id probe on every call — the endpoint is
   * Sepolia by definition, and it halves the requests each refresh makes.
   */
  useEffect(() => {
    setFallback(
      new JsonRpcProvider(FALLBACK_RPC, SEPOLIA_CHAIN_ID, {
        staticNetwork: true,
      }),
    );
  }, []);

  const notify = useCallback((text: string, error = false, hash?: string) => {
    setToast({ text, error, hash });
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

  // the wallet when connected, otherwise the public endpoint
  const reader = provider ?? fallback;

  const read = useCallback(
    (addr: string, abi: string[]) => {
      if (!reader || !addr) return null;
      return new Contract(addr, abi, reader);
    },
    [reader],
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
        notify(`${label} — MINING`, false, tx.hash);
        await tx.wait();
        notify(`${label} — CONFIRMED`, false, tx.hash);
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
        : fallback
          ? "SEPOLIA (READ-ONLY)"
          : "NOT CONNECTED",
      provider,
      fallback,
      reader,
      busy,
      toast,
      connect,
      notify,
      read,
      send,
    }),
    [
      account, chainId, provider, fallback, reader,
      busy, toast, connect, notify, read, send,
    ],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export { CAMPAIGN_ABI, FACTORY_ABI, MUTUAL_ABI };
