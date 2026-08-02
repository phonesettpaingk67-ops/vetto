export const MUTUAL_ADDRESS = "0x757A3e38C44537ae4bF973184b3432b1ec72079b";
export const FACTORY_ADDRESS = "0xb0fB28Ea53a567048b4A369b00426E4918f2adD9";

export const SEPOLIA_CHAIN_ID = 11155111;

/**
 * Read endpoints, tried in order and rotated on failure. All reads go through
 * these rather than through the wallet, so a connected MetaMask never sits in
 * the hot path and rate limiting on one host does not take the page down.
 */
export const READ_RPCS = [
  "https://ethereum-sepolia-rpc.publicnode.com",
  "https://rpc.sepolia.org",
  "https://sepolia.drpc.org",
];

export const ETHERSCAN_BASE = "https://sepolia.etherscan.io";

export const CHAIN_NAMES: Record<number, string> = {
  1: "MAINNET",
  11155111: "SEPOLIA",
  1337: "LOCAL",
  31337: "LOCAL",
};

export const FACTORY_ABI = [
  "function campaignCount() view returns (uint256)",
  "function getCampaigns(uint256,uint256) view returns (address[])",
  "function isCampaign(address) view returns (bool)",
  "function mutual() view returns (address)",
  "function platformTreasury() view returns (address)",
  "function requiredBond(uint256) view returns (uint256)",
  "function createCampaign(uint256,uint256,uint256,string) payable returns (address)",
  "event CampaignCreated(address indexed campaign, address indexed creator, uint256 goal, uint256 fundingDeadline)",
];

export const CAMPAIGN_ABI = [
  "function state() view returns (uint8)",
  "function creator() view returns (address)",
  "function description() view returns (string)",
  "function goal() view returns (uint256)",
  "function totalRaised() view returns (uint256)",
  "function donations(address) view returns (uint256)",
  "function fundingDeadline() view returns (uint256)",
  "function commitmentLock() view returns (uint256)",
  "function deliveryDeadline() view returns (uint256)",
  "function vetoEndsAt() view returns (uint256)",
  "function progressBps() view returns (uint256)",
  "function vetoBps() view returns (uint256)",
  "function confirmationBps() view returns (uint256)",
  "function backerCount() view returns (uint256)",
  "function hasVetoed(address) view returns (bool)",
  "function hasConfirmed(address) view returns (bool)",
  "function fundsReleased() view returns (bool)",
  "function vetoed() view returns (bool)",
  "function bond() view returns (uint256)",
  "function bondSettled() view returns (bool)",
  "function donate() payable",
  "function withdrawPledge()",
  "function claimRefund()",
  "function requestWithdrawal()",
  "function vetoWithdrawal()",
  "function executeWithdrawal()",
  "function confirmDelivery()",
  "function reclaimBond()",
  "function slashBond()",
  // events — required for the activity feed to decode logs
  "event DonationReceived(address indexed backer, uint256 amount, uint256 newTotal)",
  "event PledgeWithdrawn(address indexed backer, uint256 amount, uint256 newTotal)",
  "event RefundClaimed(address indexed backer, uint256 amount)",
  "event WithdrawalRequested(uint256 requestedAt, uint256 vetoEndsAt)",
  "event VetoCast(address indexed backer, uint256 weight, uint256 totalVetoWeight)",
  "event WithdrawalVetoed(uint256 vetoWeight)",
  "event FundsReleased(uint256 toCreator, uint256 toMutual, uint256 toPlatform)",
  "event DeliveryConfirmed(address indexed backer, uint256 weight, uint256 totalWeight)",
  "event CampaignDelivered(uint256 confirmedWeight)",
  "event BondReclaimed(address indexed creator, uint256 amount)",
  "event BondSlashed(uint256 amount)",
];

export const MUTUAL_ABI = [
  "function owner() view returns (address)",
  "function factory() view returns (address)",
  "function poolBalance() view returns (uint256)",
  "function maxClaimNow() view returns (uint256)",
  "function campaignRemaining(address) view returns (uint256)",
  "function campaignPaidOut(address) view returns (uint256)",
  "function totalMemberWeight() view returns (uint256)",
  "function totalPaidOut() view returns (uint256)",
  "function memberWeight(address) view returns (uint256)",
  "function pendingPayout(address) view returns (uint256)",
  "function registered(address,address) view returns (bool)",
  "function hasClaimed(address,address) view returns (bool)",
  "function hasVoted(uint256,address) view returns (bool)",
  "function claimCount() view returns (uint256)",
  "function getClaim(uint256) view returns (address,address,uint256,uint256,uint256,uint256,bool,bool)",
  "function setFactory(address)",
  "function joinMutual(address)",
  "function fileClaim(address) returns (uint256)",
  "function voteOnClaim(uint256,bool)",
  "function resolveClaim(uint256)",
  "function withdrawPayout()",
  // events — required for the activity feed to decode logs
  "event LevyReceived(address indexed campaign, uint256 amount, uint256 newPool)",
  "event MemberJoined(address indexed member, address indexed campaign, uint256 weight)",
  "event ClaimFiled(uint256 indexed claimId, address indexed claimant, address indexed campaign, uint256 amount)",
  "event VoteCast(uint256 indexed claimId, address indexed voter, bool approve, uint256 weight)",
  "event ClaimResolved(uint256 indexed claimId, bool approved, uint256 amount)",
  "event PayoutWithdrawn(address indexed member, uint256 amount)",
];

/**
 * Endpoints for eth_getLogs, tried in order.
 *
 * These are deliberately separate from FALLBACK_RPC: publicnode classifies
 * every eth_getLogs call as an archive request and answers 403 regardless of
 * how narrow the range is, while still serving eth_call perfectly well. So
 * the app reads state from one endpoint and history from another.
 */
export const LOG_RPCS = [
  "https://sepolia.gateway.tenderly.co",
  "https://sepolia.drpc.org",
];

/**
 * How far back the feed looks. Endpoints cap the span they will scan and do
 * not advertise it, so each is tried widest-first until one is accepted.
 */
export const LOG_LOOKBACKS = [500_000, 100_000, 10_000, 2_000];

/** Lifecycle states, index-matched to the contract's State enum. */
export const STAGES = [
  "Funding",
  "Failed",
  "PendingRelease",
  "VetoWindow",
  "Vetoed",
  "ReadyToRelease",
  "Delivering",
  "Delivered",
  "DeliveryFailed",
] as const;

export type Stage = (typeof STAGES)[number];

/** The happy path, drawn as the ribbon. Terminal states substitute in. */
export const RIBBON: Stage[] = [
  "Funding",
  "PendingRelease",
  "VetoWindow",
  "ReadyToRelease",
  "Delivering",
  "Delivered",
];

/** Which ribbon slot a terminal state occupies. */
export const TERMINAL: Partial<Record<Stage, Stage>> = {
  Failed: "Funding",
  Vetoed: "VetoWindow",
  DeliveryFailed: "Delivering",
};

/**
 * The settled-and-unremarkable stages use --muted rather than --dim: it is
 * the same idea as the body-text grey but tuned for scanning a pill, so the
 * two can move independently.
 */
export const STAGE_COLOR: Record<Stage, string> = {
  Funding: "var(--cyan)",
  Failed: "var(--muted)",
  PendingRelease: "var(--amber)",
  VetoWindow: "var(--amber)",
  Vetoed: "var(--muted)",
  ReadyToRelease: "var(--ok)",
  Delivering: "var(--cyan)",
  Delivered: "var(--ok)",
  DeliveryFailed: "var(--muted)",
};

/**
 * Mirrors the contract constants, grouped by what they govern: what happens
 * to the money, and what fraction of weight decides something.
 */
export const CONSTANT_GROUPS: { title: string; rows: [string, string][] }[] = [
  {
    title: "MONEY SPLIT",
    rows: [
      ["CREATOR SHARE", "96.00%"],
      ["MUTUAL LEVY", "3.00%"],
      ["PLATFORM FEE", "1.00%"],
      ["CREATOR BOND", "20% OF GOAL"],
    ],
  },
  {
    title: "THRESHOLDS & WINDOWS",
    rows: [
      ["VETO THRESHOLD", "33% OF RAISE"],
      ["CONFIRM THRESHOLD", "50% OF RAISE"],
      ["REJECT THRESHOLD", "67% OF WEIGHT"],
      ["MAX CLAIM / CLAIMANT", "20% OF POOL"],
      ["MAX CLAIM / CAMPAIGN", "30% OF POOL"],
      ["VETO PERIOD", "5 MINUTES"],
      ["CLAIM VOTING", "5 MINUTES"],
    ],
  },
];

export const BOND_BPS = 2000n;
/** Caps on what the mutual will pay: per claimant, and per campaign overall. */
export const MAX_CLAIM_BPS = 2000;
export const MAX_CAMPAIGN_BPS = 3000;
export const VETO_THRESHOLD_BPS = 3300;
export const CONFIRM_THRESHOLD_BPS = 5000;
/** Rejection is measured against total member weight, not against votes cast. */
export const REJECT_THRESHOLD_BPS = 6700;
