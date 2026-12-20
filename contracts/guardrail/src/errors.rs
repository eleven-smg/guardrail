use soroban_sdk::contracterror;

/// Stable, documented error codes. The frontend maps these to human copy,
/// so codes are part of the public API — never renumber an existing variant.
#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    /// Caller signed for an address that does not own the resource.
    NotAuthorized = 1,
    PolicyNotFound = 2,
    PlanNotFound = 3,
    SubscriptionNotFound = 4,
    /// Amount must be strictly positive.
    InvalidAmount = 5,
    /// Caps must be positive and `per_tx_cap <= period_cap`.
    InvalidCaps = 6,
    /// Period must be between 1 hour and 366 days; expiry must be in the future.
    InvalidPeriod = 7,
    PolicyPaused = 8,
    PolicyRevoked = 9,
    PolicyExpired = 10,
    /// Amount exceeds the per-transaction cap.
    OverPerTxCap = 11,
    /// Amount would exceed the remaining budget for this period.
    OverPeriodCap = 12,
    /// Merchant is not on the policy allowlist.
    MerchantNotAllowed = 13,
    /// The policy vault does not hold enough of the token.
    InsufficientBalance = 14,
    /// Only the policy owner may perform this action.
    NotPolicyOwner = 15,
    /// Plan token and policy token differ.
    TokenMismatch = 16,
    SubscriptionInactive = 17,
    SubscriptionPaused = 18,
    /// The subscription is not due for another charge yet.
    NotDue = 19,
    PlanInactive = 20,
    AlreadyRevoked = 21,
    /// Caller is neither the subscriber nor the policy owner.
    NotSubscriber = 22,
    /// Global emergency pause is engaged.
    ContractPaused = 23,
    /// Subscription already exists for this policy + plan pair.
    AlreadySubscribed = 24,
}
