// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

abstract contract ReentrancyGuard {
    uint256 private constant NOT_ENTERED = 1;
    uint256 private constant ENTERED = 2;

    uint256 private _status;

    error ReentrancyGuardReentrantCall();

    constructor() {
        _status = NOT_ENTERED;
    }

    modifier nonReentrant() {
        if (_status == ENTERED) revert ReentrancyGuardReentrantCall();
        _status = ENTERED;
        _;
        _status = NOT_ENTERED;
    }
}

abstract contract Ownable {
    address private _owner;

    error OwnableUnauthorizedAccount(address account);
    error OwnableInvalidOwner(address owner);

    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);

    constructor(address initialOwner) {
        if (initialOwner == address(0)) revert OwnableInvalidOwner(address(0));
        _owner = initialOwner;
        emit OwnershipTransferred(address(0), initialOwner);
    }

    modifier onlyOwner() {
        if (msg.sender != _owner) revert OwnableUnauthorizedAccount(msg.sender);
        _;
    }

    function owner() public view returns (address) {
        return _owner;
    }

    function transferOwnership(address newOwner) external onlyOwner {
        if (newOwner == address(0)) revert OwnableInvalidOwner(address(0));
        address old = _owner;
        _owner = newOwner;
        emit OwnershipTransferred(old, newOwner);
    }
}

interface ICampaign {
    function creator() external view returns (address);
    function totalRaised() external view returns (uint256);
    function donations(address backer) external view returns (uint256);
    function deliveryFailed() external view returns (bool);
}

interface IMutual {
    function receiveLevy(address campaign) external payable;
}

interface IFactory {
    function isCampaign(address account) external view returns (bool);
}

contract Campaign is ReentrancyGuard {

    error NotCreator();
    error CreatorCannotDonate();
    error WrongState();
    error ZeroDonation();
    error CommitmentLocked();
    error NothingToRefund();
    error AlreadyConfirmed();
    error AlreadyVetoed();
    error NotABacker();
    error BondAlreadySettled();
    error BondNotSettleable();
    error TransferFailed();
    error InvalidRange();

    enum State {
        Funding,
        Failed,
        PendingRelease,
        VetoWindow,
        Vetoed,
        ReadyToRelease,
        Delivering,
        Delivered,
        DeliveryFailed
    }

    uint256 public constant LEVY_BPS = 300;

    uint256 public constant PLATFORM_BPS = 100;

    uint256 public constant BOND_BPS = 2000;

    uint256 public constant CONFIRM_THRESHOLD_BPS = 5000;

    uint256 public constant VETO_THRESHOLD_BPS = 3300;

    uint256 public constant VETO_PERIOD = 5 minutes;

    address public immutable creator;
    address public immutable mutual;
    address public immutable platformTreasury;

    uint256 public immutable goal;
    uint256 public immutable fundingDeadline;

    uint256 public immutable commitmentLock;

    uint256 public immutable deliveryDuration;

    uint256 public immutable bond;
    bool public bondSettled;

    string public description;

    uint256 public totalRaised;
    uint256 public withdrawalRequestedAt;
    uint256 public releasedAt;
    uint256 public confirmedWeight;
    uint256 public vetoWeight;
    bool public vetoed;
    bool public fundsReleased;

    mapping(address backer => uint256 amount) public donations;
    mapping(address backer => bool) public hasConfirmed;
    mapping(address backer => bool) public hasVetoed;

    mapping(address backer => bool) public hasBacked;

    address[] private _backers;

    event DonationReceived(address indexed backer, uint256 amount, uint256 newTotal);
    event PledgeWithdrawn(address indexed backer, uint256 amount, uint256 newTotal);
    event RefundClaimed(address indexed backer, uint256 amount);
    event WithdrawalRequested(uint256 requestedAt, uint256 vetoEndsAt);
    event VetoCast(address indexed backer, uint256 weight, uint256 totalVetoWeight);
    event WithdrawalVetoed(uint256 vetoWeight);
    event FundsReleased(uint256 toCreator, uint256 toMutual, uint256 toPlatform);
    event DeliveryConfirmed(address indexed backer, uint256 weight, uint256 totalWeight);
    event CampaignDelivered(uint256 confirmedWeight);
    event BondReclaimed(address indexed creator, uint256 amount);
    event BondSlashed(uint256 amount);

    constructor(
        address _creator,
        address _mutual,
        address _platformTreasury,
        uint256 _goal,
        uint256 _fundingMinutes,
        uint256 _deliveryMinutes,
        string memory _description
    ) payable {
        bond = msg.value;
        creator = _creator;
        mutual = _mutual;
        platformTreasury = _platformTreasury;
        goal = _goal;
        description = _description;

        uint256 fundingDuration = _fundingMinutes * 1 minutes;
        fundingDeadline = block.timestamp + fundingDuration;
        commitmentLock = fundingDeadline - (fundingDuration / 10);
        deliveryDuration = _deliveryMinutes * 1 minutes;
    }

    function state() public view returns (State) {
        if (block.timestamp < fundingDeadline) return State.Funding;
        if (totalRaised < goal) return State.Failed;
        if (vetoed) return State.Vetoed;

        if (!fundsReleased) {
            if (withdrawalRequestedAt == 0) return State.PendingRelease;
            if (block.timestamp < withdrawalRequestedAt + VETO_PERIOD) {
                return State.VetoWindow;
            }
            return State.ReadyToRelease;
        }

        if (confirmedWeight * 10_000 >= totalRaised * CONFIRM_THRESHOLD_BPS) {
            return State.Delivered;
        }
        if (block.timestamp < releasedAt + deliveryDuration) return State.Delivering;
        return State.DeliveryFailed;
    }

    function deliveryFailed() external view returns (bool) {
        return state() == State.DeliveryFailed;
    }

    function deliveryDeadline() external view returns (uint256) {
        if (releasedAt == 0) return 0;
        return releasedAt + deliveryDuration;
    }

    function donate() public payable {
        if (state() != State.Funding) revert WrongState();
        if (msg.value == 0) revert ZeroDonation();

        if (msg.sender == creator) revert CreatorCannotDonate();

        if (!hasBacked[msg.sender]) {
            hasBacked[msg.sender] = true;
            _backers.push(msg.sender);
        }

        unchecked {
            donations[msg.sender] += msg.value;
            totalRaised += msg.value;
        }

        emit DonationReceived(msg.sender, msg.value, totalRaised);
    }

    receive() external payable {
        donate();
    }

    function withdrawPledge() external nonReentrant {
        if (state() != State.Funding) revert WrongState();
        if (block.timestamp >= commitmentLock) revert CommitmentLocked();

        uint256 amount = donations[msg.sender];
        if (amount == 0) revert NothingToRefund();

        donations[msg.sender] = 0;
        unchecked {
            totalRaised -= amount;
        }

        emit PledgeWithdrawn(msg.sender, amount, totalRaised);
        _send(msg.sender, amount);
    }

    function claimRefund() external nonReentrant {
        State s = state();
        if (s != State.Failed && s != State.Vetoed) revert WrongState();

        uint256 amount = donations[msg.sender];
        if (amount == 0) revert NothingToRefund();

        donations[msg.sender] = 0;

        emit RefundClaimed(msg.sender, amount);
        _send(msg.sender, amount);
    }

    function requestWithdrawal() external {
        if (msg.sender != creator) revert NotCreator();
        if (state() != State.PendingRelease) revert WrongState();

        withdrawalRequestedAt = block.timestamp;
        emit WithdrawalRequested(block.timestamp, block.timestamp + VETO_PERIOD);
    }

    function vetoWithdrawal() external {
        if (state() != State.VetoWindow) revert WrongState();

        uint256 weight = donations[msg.sender];
        if (weight == 0) revert NotABacker();
        if (hasVetoed[msg.sender]) revert AlreadyVetoed();

        hasVetoed[msg.sender] = true;
        unchecked {
            vetoWeight += weight;
        }

        emit VetoCast(msg.sender, weight, vetoWeight);

        if (vetoWeight * 10_000 >= totalRaised * VETO_THRESHOLD_BPS) {
            vetoed = true;
            emit WithdrawalVetoed(vetoWeight);
        }
    }

    function executeWithdrawal() external nonReentrant {
        if (msg.sender != creator) revert NotCreator();
        if (state() != State.ReadyToRelease) revert WrongState();

        fundsReleased = true;
        releasedAt = block.timestamp;

        uint256 raise = address(this).balance - (bondSettled ? 0 : bond);
        uint256 levy = (raise * LEVY_BPS) / 10_000;
        uint256 platformFee = (raise * PLATFORM_BPS) / 10_000;
        uint256 payout = raise - levy - platformFee;

        emit FundsReleased(payout, levy, platformFee);

        IMutual(mutual).receiveLevy{value: levy}(address(this));
        _send(platformTreasury, platformFee);
        _send(creator, payout);
    }

    function reclaimBond() external nonReentrant {
        if (msg.sender != creator) revert NotCreator();
        if (bondSettled) revert BondAlreadySettled();

        State st = state();
        if (st != State.Delivered && st != State.Failed && st != State.Vetoed) {
            revert BondNotSettleable();
        }

        bondSettled = true;
        emit BondReclaimed(creator, bond);
        _send(creator, bond);
    }

    function slashBond() external nonReentrant {
        if (bondSettled) revert BondAlreadySettled();
        if (state() != State.DeliveryFailed) revert BondNotSettleable();

        bondSettled = true;
        emit BondSlashed(bond);
        IMutual(mutual).receiveLevy{value: bond}(address(this));
    }

    function confirmDelivery() external {
        if (state() != State.Delivering) revert WrongState();

        uint256 weight = donations[msg.sender];
        if (weight == 0) revert NotABacker();
        if (hasConfirmed[msg.sender]) revert AlreadyConfirmed();

        hasConfirmed[msg.sender] = true;
        unchecked {
            confirmedWeight += weight;
        }

        emit DeliveryConfirmed(msg.sender, weight, confirmedWeight);

        if (state() == State.Delivered) {
            emit CampaignDelivered(confirmedWeight);
        }
    }

    function progressBps() external view returns (uint256) {
        return (totalRaised * 10_000) / goal;
    }

    function confirmationBps() external view returns (uint256) {
        if (totalRaised == 0) return 0;
        return (confirmedWeight * 10_000) / totalRaised;
    }

    function vetoBps() external view returns (uint256) {
        if (totalRaised == 0) return 0;
        return (vetoWeight * 10_000) / totalRaised;
    }

    function vetoEndsAt() external view returns (uint256) {
        if (withdrawalRequestedAt == 0) return 0;
        return withdrawalRequestedAt + VETO_PERIOD;
    }

    function backerCount() external view returns (uint256) {
        return _backers.length;
    }

    function getBackers(uint256 offset, uint256 limit)
        external
        view
        returns (address[] memory page)
    {
        uint256 total = _backers.length;
        if (offset > total) revert InvalidRange();

        uint256 end = offset + limit;
        if (end > total) end = total;

        page = new address[](end - offset);
        for (uint256 i = offset; i < end; ++i) {
            page[i - offset] = _backers[i];
        }
    }

    function _send(address to, uint256 amount) private {
        (bool ok, ) = payable(to).call{value: amount}("");
        if (!ok) revert TransferFailed();
    }
}

contract CampaignFactory {

    error InvalidGoal();
    error InvalidDuration();
    error EmptyDescription();
    error InvalidRange();
    error IncorrectBond();

    address public immutable mutual;
    address public immutable platformTreasury;

    address[] private _campaigns;
    mapping(address => bool) public isCampaign;

    event CampaignCreated(
        address indexed campaign,
        address indexed creator,
        uint256 goal,
        uint256 fundingDeadline
    );

    constructor(address _mutual, address _platformTreasury) {
        mutual = _mutual;
        platformTreasury = _platformTreasury;
    }

    function createCampaign(
        uint256 goalInWei,
        uint256 fundingMinutes,
        uint256 deliveryMinutes,
        string calldata campaignDescription
    ) external payable returns (address campaign) {
        if (goalInWei == 0) revert InvalidGoal();
        if (msg.value != requiredBond(goalInWei)) revert IncorrectBond();

        if (fundingMinutes < 10 || fundingMinutes > 365 days / 1 minutes) {
            revert InvalidDuration();
        }
        if (deliveryMinutes == 0 || deliveryMinutes > 365 days / 1 minutes) {
            revert InvalidDuration();
        }
        if (bytes(campaignDescription).length == 0) revert EmptyDescription();

        campaign = address(
            new Campaign{value: msg.value}(
                msg.sender,
                mutual,
                platformTreasury,
                goalInWei,
                fundingMinutes,
                deliveryMinutes,
                campaignDescription
            )
        );

        isCampaign[campaign] = true;
        _campaigns.push(campaign);

        emit CampaignCreated(
            campaign,
            msg.sender,
            goalInWei,
            Campaign(payable(campaign)).fundingDeadline()
        );
    }

    function requiredBond(uint256 goalInWei) public pure returns (uint256) {
        return (goalInWei * 2000) / 10_000;
    }

    function campaignCount() external view returns (uint256) {
        return _campaigns.length;
    }

    function getCampaigns(uint256 offset, uint256 limit)
        external
        view
        returns (address[] memory page)
    {
        uint256 total = _campaigns.length;
        if (offset > total) revert InvalidRange();

        uint256 end = offset + limit;
        if (end > total) end = total;

        page = new address[](end - offset);
        for (uint256 i = offset; i < end; ++i) {
            page[i - offset] = _campaigns[i];
        }
    }
}

contract BackerProtectionMutual is Ownable, ReentrancyGuard {

    error FactoryAlreadySet();
    error FactoryNotSet();
    error NotARegisteredCampaign();
    error NotAMember();
    error AlreadyRegistered();
    error NotABacker();
    error CampaignNotFailed();
    error ClaimAlreadyFiled();
    error ClaimNotFound();
    error VotingClosed();
    error VotingStillOpen();
    error AlreadyVoted();
    error CannotVoteOwnClaim();
    error AlreadyResolved();
    error InsufficientPool();
    error NothingToWithdraw();
    error TransferFailed();

    struct Claim {
        address claimant;
        address campaign;
        uint256 amount;
        uint256 votingEnds;
        uint256 approveWeight;
        uint256 rejectWeight;
        bool resolved;
        bool approved;
    }

    uint256 public constant VOTING_PERIOD = 5 minutes;

    uint256 public constant MAX_CLAIM_BPS = 2000;

    uint256 public constant MAX_CAMPAIGN_BPS = 3000;

    uint256 public constant REJECT_THRESHOLD_BPS = 6700;

    IFactory public factory;

    uint256 public poolBalance;
    uint256 public totalMemberWeight;
    uint256 public totalPaidOut;

    mapping(address member => uint256 weight) public memberWeight;

    mapping(address member => mapping(address campaign => bool)) public registered;

    Claim[] private _claims;
    mapping(uint256 claimId => mapping(address voter => bool)) public hasVoted;
    mapping(address claimant => mapping(address campaign => bool)) public hasClaimed;
    mapping(address campaign => uint256 paid) public campaignPaidOut;

    mapping(address => uint256) public pendingPayout;

    event LevyReceived(address indexed campaign, uint256 amount, uint256 newPool);
    event MemberJoined(address indexed member, address indexed campaign, uint256 weight);
    event ClaimFiled(uint256 indexed claimId, address indexed claimant, address indexed campaign, uint256 amount);
    event VoteCast(uint256 indexed claimId, address indexed voter, bool approve, uint256 weight);
    event ClaimResolved(uint256 indexed claimId, bool approved, uint256 amount);
    event PayoutWithdrawn(address indexed member, uint256 amount);

    constructor() Ownable(msg.sender) {}

    function setFactory(address _factory) external onlyOwner {
        if (address(factory) != address(0)) revert FactoryAlreadySet();
        factory = IFactory(_factory);
    }

    function receiveLevy(address campaign) external payable {
        if (address(factory) == address(0)) revert FactoryNotSet();
        if (msg.sender != campaign) revert NotARegisteredCampaign();
        if (!factory.isCampaign(campaign)) revert NotARegisteredCampaign();

        unchecked {
            poolBalance += msg.value;
        }

        emit LevyReceived(campaign, msg.value, poolBalance);
    }

    function joinMutual(address campaign) external {
        if (address(factory) == address(0)) revert FactoryNotSet();
        if (!factory.isCampaign(campaign)) revert NotARegisteredCampaign();
        if (registered[msg.sender][campaign]) revert AlreadyRegistered();

        uint256 weight = ICampaign(campaign).donations(msg.sender);
        if (weight == 0) revert NotABacker();

        registered[msg.sender][campaign] = true;
        unchecked {
            memberWeight[msg.sender] += weight;
            totalMemberWeight += weight;
        }

        emit MemberJoined(msg.sender, campaign, weight);
    }

    function fileClaim(address campaign) external returns (uint256 claimId) {
        if (address(factory) == address(0)) revert FactoryNotSet();
        if (!factory.isCampaign(campaign)) revert NotARegisteredCampaign();
        if (memberWeight[msg.sender] == 0) revert NotAMember();
        if (hasClaimed[msg.sender][campaign]) revert ClaimAlreadyFiled();

        if (!ICampaign(campaign).deliveryFailed()) revert CampaignNotFailed();

        uint256 lost = ICampaign(campaign).donations(msg.sender);
        if (lost == 0) revert NotABacker();

        uint256 amount = lost;

        uint256 claimantCap = (poolBalance * MAX_CLAIM_BPS) / 10_000;
        if (amount > claimantCap) amount = claimantCap;

        uint256 remaining = campaignRemaining(campaign);
        if (amount > remaining) amount = remaining;

        if (amount == 0) revert InsufficientPool();

        hasClaimed[msg.sender][campaign] = true;

        claimId = _claims.length;
        _claims.push(
            Claim({
                claimant: msg.sender,
                campaign: campaign,
                amount: amount,
                votingEnds: block.timestamp + VOTING_PERIOD,
                approveWeight: 0,
                rejectWeight: 0,
                resolved: false,
                approved: false
            })
        );

        emit ClaimFiled(claimId, msg.sender, campaign, amount);
    }

    function voteOnClaim(uint256 claimId, bool approve) external {
        if (claimId >= _claims.length) revert ClaimNotFound();
        Claim storage c = _claims[claimId];

        if (block.timestamp >= c.votingEnds) revert VotingClosed();
        if (c.resolved) revert AlreadyResolved();
        if (msg.sender == c.claimant) revert CannotVoteOwnClaim();
        if (hasVoted[claimId][msg.sender]) revert AlreadyVoted();

        uint256 weight = memberWeight[msg.sender];
        if (weight == 0) revert NotAMember();

        hasVoted[claimId][msg.sender] = true;

        unchecked {
            if (approve) {
                c.approveWeight += weight;
            } else {
                c.rejectWeight += weight;
            }
        }

        emit VoteCast(claimId, msg.sender, approve, weight);
    }

    function resolveClaim(uint256 claimId) external {
        if (claimId >= _claims.length) revert ClaimNotFound();
        Claim storage c = _claims[claimId];

        if (block.timestamp < c.votingEnds) revert VotingStillOpen();
        if (c.resolved) revert AlreadyResolved();

        c.resolved = true;

        uint256 blockingWeight = totalMemberWeight * REJECT_THRESHOLD_BPS;
        bool blocked = c.rejectWeight * 10_000 >= blockingWeight;

        uint256 payout = c.amount;
        uint256 remaining = campaignRemaining(c.campaign);
        if (payout > remaining) payout = remaining;
        if (payout > poolBalance) payout = poolBalance;

        if (!blocked && payout > 0) {
            c.approved = true;
            c.amount = payout;

            unchecked {
                poolBalance -= payout;
                totalPaidOut += payout;
                campaignPaidOut[c.campaign] += payout;
                pendingPayout[c.claimant] += payout;
            }
        }

        emit ClaimResolved(claimId, c.approved, c.approved ? payout : 0);
    }

    function withdrawPayout() external nonReentrant {
        uint256 amount = pendingPayout[msg.sender];
        if (amount == 0) revert NothingToWithdraw();

        pendingPayout[msg.sender] = 0;

        emit PayoutWithdrawn(msg.sender, amount);

        (bool ok, ) = payable(msg.sender).call{value: amount}("");
        if (!ok) revert TransferFailed();
    }

    function claimCount() external view returns (uint256) {
        return _claims.length;
    }

    function getClaim(uint256 claimId)
        external
        view
        returns (
            address claimant,
            address campaign,
            uint256 amount,
            uint256 votingEnds,
            uint256 approveWeight,
            uint256 rejectWeight,
            bool resolved,
            bool approved
        )
    {
        if (claimId >= _claims.length) revert ClaimNotFound();
        Claim storage c = _claims[claimId];
        return (
            c.claimant,
            c.campaign,
            c.amount,
            c.votingEnds,
            c.approveWeight,
            c.rejectWeight,
            c.resolved,
            c.approved
        );
    }

    function campaignRemaining(address campaign) public view returns (uint256) {
        uint256 paid = campaignPaidOut[campaign];
        uint256 cap = ((poolBalance + paid) * MAX_CAMPAIGN_BPS) / 10_000;
        return cap > paid ? cap - paid : 0;
    }

    function maxClaimNow() external view returns (uint256) {
        return (poolBalance * MAX_CLAIM_BPS) / 10_000;
    }
}
