use soroban_sdk::{contracttype, Address, String, Vec};

/// A spending policy: an owner grants a subject a bounded allowance held in a
/// contract vault. Every spend is validated against this struct on-chain.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Policy {
    pub id: u64,
    pub owner: Address,
    pub subject: Address,
    pub token: Address,
    pub label: String,
    pub per_tx_cap: i128,
    pub period_cap: i128,
    pub period_seconds: u64,
    pub period_start: u64,
    pub period_spent: i128,
    pub total_spent: i128,
    pub spend_count: u32,
    pub allow_all_merchants: bool,
    pub allowlist: Vec<Address>,
    pub expires_at: u64,
    pub paused: bool,
    pub revoked: bool,
    pub created_at: u64,
    pub balance: i128,
}

/// Derived, rollover-aware view used by the dashboard.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PolicyStatus {
    pub paused: bool,
    pub revoked: bool,
    pub expired: bool,
    pub per_tx_cap: i128,
    pub period_cap: i128,
    pub period_spent: i128,
    pub remaining_period: i128,
    pub remaining_tx: i128,
    pub balance: i128,
    pub period_ends_at: u64,
    pub expires_at: u64,
    pub spend_count: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Plan {
    pub id: u64,
    pub merchant: Address,
    pub token: Address,
    pub name: String,
    pub price: i128,
    pub period_seconds: u64,
    pub active: bool,
    pub subscriber_count: u32,
    pub created_at: u64,
}

/// A pre-authorized recurring charge. The merchant may pull `plan.price` once
/// per period, and only while the linked policy allows it.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Subscription {
    pub id: u64,
    pub plan_id: u64,
    pub policy_id: u64,
    pub subscriber: Address,
    pub merchant: Address,
    pub token: Address,
    pub amount: i128,
    pub active: bool,
    pub paused: bool,
    pub last_charged_at: u64,
    pub next_charge_at: u64,
    pub charge_count: u32,
    pub total_charged: i128,
    pub created_at: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Stats {
    pub policies: u64,
    pub plans: u64,
    pub subscriptions: u64,
    pub volume: i128,
    pub paused: bool,
}
