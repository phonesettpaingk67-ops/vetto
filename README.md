# Vetto — Backer Protection Protocol

Crowdfunding where backers can veto a creator's withdrawal before funds move,
and claim partial compensation from a mutual insurance pool when delivery
never happens.

There are three main contracts: backerprotectionmutual, campaignfactory and campaign.
For deploying, first deploy backer contract first and factorycampaign second.
And add factorycampaign contract address to backer contract.

**Live:** https://vetto-protocol.vercel.app
**Network:** Sepolia

| Contract | Address |
|---|---|
| BackerProtectionMutual | `0x757A3e38C44537ae4bF973184b3432b1ec72079b` |
| CampaignFactory | `0xb0fB28Ea53a567048b4A369b00426E4918f2adD9` |

## Stack

Next.js 15 (App Router) · React 19 · TypeScript · ethers v6

No backend and no database — the chain holds all state, and the browser reads
it directly through the user's wallet.

## Running locally

```bash
npm install
npm run dev
```

Open http://localhost:3000 with MetaMask on Sepolia.

## Structure

```
app/
  layout.tsx          metadata, fonts, theme attribute
  page.tsx            tab shell and header
  globals.css         both themes, all layout
components/
  WalletProvider.tsx  connect, contract handles, tx lifecycle
  SetupTab.tsx        contract wiring + protocol constants
  CampaignsTab.tsx    registry list + create form
  CampaignTab.tsx     ribbon, countdown, meters, actions
  PoolTab.tsx         pool balance + membership
  ClaimsTab.tsx       claims docket + file a claim
  ui.tsx              shared pills, meters, toast, theme toggle
lib/
  contracts.ts        ABIs, addresses, stage names, constants
  format.ts           BigInt/ETH formatting, revert decoding
  useChainData.ts     loads campaigns, pool and claims; polls every 12s
```

## Notes

Every value read from a contract is a `bigint`. Use `eth()` from `lib/format`
to display and `parseEther()` to send.

Button gating mirrors the contract state machine — a disabled button means the
call would revert on-chain.

The countdown only ticks after mount, since rendering a time on the server
would differ from the first client render and trip a hydration warning.

CSC445 Section 141 — Group 19
Phone Sett Paing Kyaw, 
Thiha Nyein, 
Ar Kar Min.
