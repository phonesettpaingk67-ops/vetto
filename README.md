# Vetto

**Crowdfunding where backers keep a hand on the money.**

On a normal crowdfunding platform, the moment a campaign hits its goal the creator walks away with the funds and backers have no recourse. Vetto adds two protections on top of the usual pledge-and-hope model:

1. **A backer veto.** When a creator requests their withdrawal, funds do not move immediately. A veto window opens, and backers who are unhappy can vote to block the release. If enough weight votes against, the withdrawal is cancelled and every backer can claim a full refund.
2. **A mutual insurance pool.** Every successful release pays a small levy into a shared pool. If a creator takes the money and never delivers, backers who joined the mutual can file a claim and recover part of what they lost — decided by a vote of the other members, not by an administrator.

Live demo: **[vetto-protocol.vercel.app](https://vetto-protocol.vercel.app)**

---

## Deployed contracts (Sepolia testnet)

| Contract | Address |
| --- | --- |
| `BackerProtectionMutual` | [`0x757A3e38C44537ae4bF973184b3432b1ec72079b`](https://sepolia.etherscan.io/address/0x757A3e38C44537ae4bF973184b3432b1ec72079b) |
| `CampaignFactory` | [`0xb0fB28Ea53a567048b4A369b00426E4918f2adD9`](https://sepolia.etherscan.io/address/0xb0fB28Ea53a567048b4A369b00426E4918f2adD9) |

Everything runs on Sepolia, so no real funds are ever at risk. You need a wallet with Sepolia test ETH from a public faucet.

---

## How a campaign flows

```
Funding ──> goal missed ─────────────────────────> Failed ──> refunds
   │
   └──> goal met ──> PendingRelease
                        │  creator calls requestWithdrawal()
                        ▼
                    VetoWindow ──> enough veto weight ──> Vetoed ──> refunds
                        │
                        │  window passes
                        ▼
                    ReadyToRelease ──> executeWithdrawal()
                        │
                        ▼
                    Delivering ──> backers confirm ──> Delivered
                        │
                        │  delivery deadline passes without enough confirmations
                        ▼
                    DeliveryFailed ──> bond slashed, insurance claims open
```

### The mechanics

**Creator bond.** Creating a campaign requires posting a bond of 20% of the funding goal out of the creator's own pocket. The bond comes back if the campaign delivers, fails to fund, or is vetoed. If the campaign funds, the creator takes the money, and delivery never happens, the bond is slashed into the mutual pool — so the pool is funded partly by the creators who caused the losses.

**Pledging and cooling off.** Backers pledge any amount while the campaign is funding, and can pull their pledge back at any point before the *commitment lock* — a cutoff at the last 10% of the funding period. The lock exists so a campaign cannot be sniped out of its goal in the final seconds.

**The veto.** After the funding deadline passes with the goal met, the creator calls `requestWithdrawal()`, which opens a 5-minute veto window. Any backer can cast a veto weighted by how much they pledged. If vetoing backers represent **33%** of the total raised, the withdrawal is permanently blocked and the campaign moves to `Vetoed`, where every backer can claim a full refund. Nothing has left the contract at this point — the veto happens *before* funds move, not after.

**The release.** If the window closes without the veto threshold being met, the creator can execute the withdrawal. The raise is split three ways: **3%** levy to the mutual pool, **1%** platform fee, and the remaining **96%** to the creator.

**Delivery confirmation.** Once funds are released, the campaign enters a delivery period set by the creator. Backers confirm delivery as they receive what they were promised. When confirmations reach **50%** of the raise by weight, the campaign is `Delivered` and the creator reclaims their bond. If the delivery deadline passes without that, the campaign is `DeliveryFailed`, the bond is slashed into the pool, and insurance claims open.

### The mutual insurance pool

Backers opt in by calling `joinMutual()` on a campaign they backed; their pledge size becomes their voting weight in the mutual. Membership is what earns the right both to claim and to vote on other people's claims.

When a campaign lands in `DeliveryFailed`, any member who backed it can file a claim. Note the deliberate limits:

- A single claim is capped at **20% of the current pool**.
- All claims against one campaign are capped at **30% of the pool**.
- Claims open a **5-minute vote**, and are approved *unless* **67%** of total member weight actively votes to reject. Silence approves — the burden is on the membership to block a bad claim, not on an honest backer to campaign for their own payout.
- Claimants cannot vote on their own claim.

Payouts are pull-based: a resolved claim credits `pendingPayout`, and the member withdraws it themselves. This is partial compensation by design — the pool is a shared buffer, not a guarantee of being made whole.

---

## Repository contents

| File | What it is |
| --- | --- |
| `Vetto.sol` | All three contracts — `Campaign`, `CampaignFactory`, `BackerProtectionMutual` — plus minimal in-file `Ownable` and `ReentrancyGuard`, with no external dependencies. Solidity `^0.8.24`. |
| `index.html` | The entire frontend: a single self-contained page (no build step) using ethers.js v6 from a CDN, talking to MetaMask. |

### Parameters at a glance

| Parameter | Value |
| --- | --- |
| Creator bond | 20% of goal |
| Mutual levy on release | 3% |
| Platform fee on release | 1% |
| Veto threshold | 33% of raise by weight |
| Veto window | 5 minutes |
| Delivery confirmation threshold | 50% of raise by weight |
| Max single insurance claim | 20% of pool |
| Max claims per campaign | 30% of pool |
| Claim rejection threshold | 67% of member weight |
| Claim voting period | 5 minutes |

The 5-minute windows are intentionally short so the full lifecycle can be demonstrated in a single sitting. A production deployment would use days.

---

## Running it

**Use the deployed version.** Open [vetto-protocol.vercel.app](https://vetto-protocol.vercel.app), connect MetaMask on Sepolia, and use the SETUP tab — the contract addresses are pre-filled.

**Run the frontend locally.** `index.html` has no build step and no dependencies to install:

```bash
python -m http.server 8000
```

Then open `http://localhost:8000`. Opening the file directly with `file://` also works.

**Deploy your own contracts.** Compile `Vetto.sol` in [Remix](https://remix.ethereum.org) with Solidity 0.8.24, then:

1. Deploy `BackerProtectionMutual` (no constructor arguments).
2. Deploy `CampaignFactory` with the mutual's address and a platform treasury address.
3. Call `setFactory(factoryAddress)` on the mutual — it can only be set once, and campaigns cannot pay levies or accept members until it is.
4. Paste both addresses into the SETUP tab of the frontend.

### Walking through the demo

The frontend has five tabs — SETUP, CAMPAIGNS, CAMPAIGN, POOL, CLAIMS — which follow the lifecycle in order. A full run needs at least two accounts (a creator and a backer), and is easiest with three so vote thresholds are visible:

1. **Creator** creates a campaign, sending the 20% bond as the transaction value.
2. **Backers** pledge until the goal is met, then wait for the funding deadline.
3. **Creator** requests withdrawal. **Backers** either veto (to see a blocked release and refunds) or let the window pass.
4. **Creator** executes the withdrawal — watch the levy land in the pool on the POOL tab.
5. **Backers** join the mutual, then either confirm delivery, or let the delivery deadline pass to reach `DeliveryFailed`.
6. **Backers** file a claim on the CLAIMS tab, other members vote, and after the voting period anyone resolves it and the claimant withdraws.

---

## Course

**CSC445 — Section 141 — Group 19**

- Phone Sett Paing Kyaw
- Thiha Nyein
- Arkar Min

## Disclaimer

Coursework, deployed to a testnet, not audited. The contracts have known simplifications — the veto and confirmation thresholds assume backers actually participate, and the mutual's claim vote is open to anyone with membership weight. Do not use with real funds.
