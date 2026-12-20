use soroban_sdk::{contracttype, Address, Env};

/// ~5s per ledger on Stellar.
pub const DAY_IN_LEDGERS: u32 = 17_280;
/// Bump when an entry has less than 30 days left…
pub const BUMP_THRESHOLD: u32 = 30 * DAY_IN_LEDGERS;
/// …extending it to 120 days.
pub const BUMP_EXTEND: u32 = 120 * DAY_IN_LEDGERS;

pub const MIN_PERIOD: u64 = 3_600; // 1 hour
pub const MAX_PERIOD: u64 = 366 * 86_400; // 366 days

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum DataKey {
    // instance
    Admin,
    PolicyCount,
    PlanCount,
    SubCount,
    Volume,
    Paused,
    // persistent
    Policy(u64),
    OwnerPolicies(Address),
    SubjectPolicies(Address),
    Plan(u64),
    MerchantPlans(Address),
    Sub(u64),
    SubscriberSubs(Address),
    PlanSubs(u64),
}

pub fn bump(env: &Env, key: &DataKey) {
    if env.storage().persistent().has(key) {
        env.storage()
            .persistent()
            .extend_ttl(key, BUMP_THRESHOLD, BUMP_EXTEND);
    }
}

pub fn bump_instance(env: &Env) {
    env.storage()
        .instance()
        .extend_ttl(BUMP_THRESHOLD, BUMP_EXTEND);
}

/// Monotonic counter stored in instance storage (always TTL-fresh).
pub fn next_count(env: &Env, key: &DataKey) -> u64 {
    let n: u64 = env.storage().instance().get(key).unwrap_or(0) + 1;
    env.storage().instance().set(key, &n);
    n
}

pub fn add_volume(env: &Env, amount: i128) {
    let v: i128 = env.storage().instance().get(&DataKey::Volume).unwrap_or(0);
    env.storage()
        .instance()
        .set(&DataKey::Volume, &v.saturating_add(amount));
}

pub fn is_paused(env: &Env) -> bool {
    env.storage()
        .instance()
        .get::<DataKey, bool>(&DataKey::Paused)
        .unwrap_or(false)
}
