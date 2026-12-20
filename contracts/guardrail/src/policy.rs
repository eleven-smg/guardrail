use soroban_sdk::{token, Address, Env, String, Vec};

use crate::errors::Error;
use crate::events;
use crate::storage::{
    add_volume, bump, bump_instance, is_paused, next_count, DataKey, MAX_PERIOD, MIN_PERIOD,
};
use crate::types::{Policy, PolicyStatus};

fn load(env: &Env, id: u64) -> Result<Policy, Error> {
    env.storage()
        .persistent()
        .get::<DataKey, Policy>(&DataKey::Policy(id))
        .ok_or(Error::PolicyNotFound)
}

fn save(env: &Env, p: &Policy) {
    env.storage()
        .persistent()
        .set(&DataKey::Policy(p.id), p);
    bump(env, &DataKey::Policy(p.id));
    bump(env, &DataKey::OwnerPolicies(p.owner.clone()));
    bump(env, &DataKey::SubjectPolicies(p.subject.clone()));
}

fn push_index(env: &Env, key: DataKey, id: u64) {
    let mut v: Vec<u64> = env
        .storage()
        .persistent()
        .get(&key)
        .unwrap_or_else(|| Vec::new(env));
    v.push_back(id);
    env.storage().persistent().set(&key, &v);
    bump(env, &key);
}

fn index(env: &Env, key: &DataKey) -> Vec<u64> {
    let v: Vec<u64> = env
        .storage()
        .persistent()
        .get(key)
        .unwrap_or_else(|| Vec::new(env));
    bump(env, key);
    v
}

pub(crate) fn allowed(p: &Policy, merchant: &Address) -> bool {
    if p.allow_all_merchants {
        return true;
    }
    p.allowlist.iter().any(|m| m == *merchant)
}

/// The single source of truth for "may this payment happen?".
/// Returns the effective `period_spent` (post-rollover) when the payment is legal.
pub(crate) fn validate(
    env: &Env,
    p: &Policy,
    merchant: &Address,
    amount: i128,
    now: u64,
) -> Result<i128, Error> {
    if is_paused(env) {
        return Err(Error::ContractPaused);
    }
    if p.revoked {
        return Err(Error::PolicyRevoked);
    }
    if p.paused {
        return Err(Error::PolicyPaused);
    }
    if p.expires_at != 0 && now > p.expires_at {
        return Err(Error::PolicyExpired);
    }
    if amount <= 0 {
        return Err(Error::InvalidAmount);
    }
    if amount > p.per_tx_cap {
        return Err(Error::OverPerTxCap);
    }
    if !allowed(p, merchant) {
        return Err(Error::MerchantNotAllowed);
    }
    let period_ended = now >= p.period_start.saturating_add(p.period_seconds);
    let spent = if period_ended { 0 } else { p.period_spent };
    if spent.saturating_add(amount) > p.period_cap {
        return Err(Error::OverPeriodCap);
    }
    if p.balance < amount {
        return Err(Error::InsufficientBalance);
    }
    Ok(spent)
}

/// Validates, books and transfers a payment out of the policy vault.
/// Shared by one-off `spend` and by subscription `charge`, so a subscription can
/// never bypass a rule that a manual purchase has to respect.
pub(crate) fn apply_spend(
    env: &Env,
    policy_id: u64,
    merchant: &Address,
    amount: i128,
) -> Result<i128, Error> {
    let mut p = load(env, policy_id)?;
    let now = env.ledger().timestamp();
    let spent = validate(env, &p, merchant, amount, now)?;

    if now >= p.period_start.saturating_add(p.period_seconds) {
        p.period_start = now;
    }
    p.period_spent = spent.saturating_add(amount);
    p.total_spent = p.total_spent.saturating_add(amount);
    p.spend_count += 1;
    p.balance = p.balance.saturating_sub(amount);

    token::Client::new(env, &p.token).transfer(
        &env.current_contract_address(),
        merchant,
        &amount,
    );

    save(env, &p);
    add_volume(env, amount);
    let remaining = p.period_cap.saturating_sub(p.period_spent);
    events::spent(env, p.id, &p.subject, merchant, amount, remaining);
    Ok(remaining)
}

#[allow(clippy::too_many_arguments)]
pub fn create_policy(
    env: &Env,
    owner: Address,
    subject: Address,
    token: Address,
    label: String,
    per_tx_cap: i128,
    period_cap: i128,
    period_seconds: u64,
    allow_all_merchants: bool,
    allowlist: Vec<Address>,
    expires_at: u64,
) -> Result<u64, Error> {
    owner.require_auth();
    bump_instance(env);

    if per_tx_cap <= 0 || period_cap <= 0 {
        return Err(Error::InvalidCaps);
    }
    if per_tx_cap > period_cap {
        return Err(Error::InvalidCaps);
    }
    if period_seconds < MIN_PERIOD || period_seconds > MAX_PERIOD {
        return Err(Error::InvalidPeriod);
    }
    let now = env.ledger().timestamp();
    if expires_at != 0 && expires_at <= now {
        return Err(Error::InvalidPeriod);
    }
    if !allow_all_merchants && allowlist.is_empty() {
        return Err(Error::MerchantNotAllowed);
    }

    let id = next_count(env, &DataKey::PolicyCount);
    let p = Policy {
        id,
        owner: owner.clone(),
        subject: subject.clone(),
        token: token.clone(),
        label,
        per_tx_cap,
        period_cap,
        period_seconds,
        period_start: now,
        period_spent: 0,
        total_spent: 0,
        spend_count: 0,
        allow_all_merchants,
        allowlist,
        expires_at,
        paused: false,
        revoked: false,
        created_at: now,
        balance: 0,
    };
    save(env, &p);
    push_index(env, DataKey::OwnerPolicies(owner.clone()), id);
    push_index(env, DataKey::SubjectPolicies(subject.clone()), id);
    events::policy_created(env, id, &owner, &subject, &token);
    Ok(id)
}

#[allow(clippy::too_many_arguments)]
pub fn update_policy(
    env: &Env,
    owner: Address,
    policy_id: u64,
    label: String,
    per_tx_cap: i128,
    period_cap: i128,
    period_seconds: u64,
    allow_all_merchants: bool,
    allowlist: Vec<Address>,
    expires_at: u64,
) -> Result<(), Error> {
    owner.require_auth();
    bump_instance(env);
    let mut p = load(env, policy_id)?;
    if p.owner != owner {
        return Err(Error::NotPolicyOwner);
    }
    if p.revoked {
        return Err(Error::PolicyRevoked);
    }
    if per_tx_cap <= 0 || period_cap <= 0 || per_tx_cap > period_cap {
        return Err(Error::InvalidCaps);
    }
    if period_seconds < MIN_PERIOD || period_seconds > MAX_PERIOD {
        return Err(Error::InvalidPeriod);
    }
    let now = env.ledger().timestamp();
    if expires_at != 0 && expires_at <= now {
        return Err(Error::InvalidPeriod);
    }
    if !allow_all_merchants && allowlist.is_empty() {
        return Err(Error::MerchantNotAllowed);
    }

    p.label = label;
    p.per_tx_cap = per_tx_cap;
    p.period_cap = period_cap;
    p.period_seconds = period_seconds;
    p.allow_all_merchants = allow_all_merchants;
    p.allowlist = allowlist;
    p.expires_at = expires_at;
    save(env, &p);
    events::policy_updated(env, policy_id, per_tx_cap, period_cap);
    Ok(())
}

pub fn pause_policy(env: &Env, owner: Address, policy_id: u64) -> Result<(), Error> {
    owner.require_auth();
    bump_instance(env);
    let mut p = load(env, policy_id)?;
    if p.owner != owner {
        return Err(Error::NotPolicyOwner);
    }
    if p.revoked {
        return Err(Error::PolicyRevoked);
    }
    p.paused = true;
    save(env, &p);
    events::policy_state(env, policy_id, "paused", &owner);
    Ok(())
}

pub fn resume_policy(env: &Env, owner: Address, policy_id: u64) -> Result<(), Error> {
    owner.require_auth();
    bump_instance(env);
    let mut p = load(env, policy_id)?;
    if p.owner != owner {
        return Err(Error::NotPolicyOwner);
    }
    if p.revoked {
        return Err(Error::PolicyRevoked);
    }
    p.paused = false;
    save(env, &p);
    events::policy_state(env, policy_id, "resumed", &owner);
    Ok(())
}

/// Terminal. Refunds every remaining unit in the vault to the owner.
pub fn revoke_policy(env: &Env, owner: Address, policy_id: u64) -> Result<i128, Error> {
    owner.require_auth();
    bump_instance(env);
    let mut p = load(env, policy_id)?;
    if p.owner != owner {
        return Err(Error::NotPolicyOwner);
    }
    if p.revoked {
        return Err(Error::AlreadyRevoked);
    }
    let refund = p.balance;
    p.revoked = true;
    p.paused = true;
    p.balance = 0;
    if refund > 0 {
        token::Client::new(env, &p.token).transfer(
            &env.current_contract_address(),
            &owner,
            &refund,
        );
    }
    save(env, &p);
    events::policy_revoked(env, policy_id, &owner, refund);
    Ok(refund)
}

pub fn fund_policy(
    env: &Env,
    from: Address,
    policy_id: u64,
    amount: i128,
) -> Result<i128, Error> {
    from.require_auth();
    bump_instance(env);
    if amount <= 0 {
        return Err(Error::InvalidAmount);
    }
    let mut p = load(env, policy_id)?;
    if p.revoked {
        return Err(Error::PolicyRevoked);
    }
    token::Client::new(env, &p.token).transfer(
        &from,
        &env.current_contract_address(),
        &amount,
    );
    p.balance = p.balance.saturating_add(amount);
    save(env, &p);
    events::funded(env, policy_id, &from, amount, p.balance);
    Ok(p.balance)
}

pub fn withdraw(env: &Env, owner: Address, policy_id: u64, amount: i128) -> Result<i128, Error> {
    owner.require_auth();
    bump_instance(env);
    if amount <= 0 {
        return Err(Error::InvalidAmount);
    }
    let mut p = load(env, policy_id)?;
    if p.owner != owner {
        return Err(Error::NotPolicyOwner);
    }
    if amount > p.balance {
        return Err(Error::InsufficientBalance);
    }
    p.balance = p.balance.saturating_sub(amount);
    token::Client::new(env, &p.token).transfer(&env.current_contract_address(), &owner, &amount);
    save(env, &p);
    events::withdrawn(env, policy_id, &owner, amount, p.balance);
    Ok(p.balance)
}

pub fn spend(
    env: &Env,
    subject: Address,
    policy_id: u64,
    merchant: Address,
    amount: i128,
) -> Result<i128, Error> {
    subject.require_auth();
    bump_instance(env);
    let p = load(env, policy_id)?;
    if p.subject != subject {
        return Err(Error::NotAuthorized);
    }
    apply_spend(env, policy_id, &merchant, amount)
}

pub fn can_spend(env: &Env, policy_id: u64, merchant: Address, amount: i128) -> bool {
    let p = match load(env, policy_id) {
        Ok(p) => p,
        Err(_) => return false,
    };
    validate(env, &p, &merchant, amount, env.ledger().timestamp()).is_ok()
}

pub fn policy_status(env: &Env, policy_id: u64) -> Result<PolicyStatus, Error> {
    let p = load(env, policy_id)?;
    let now = env.ledger().timestamp();
    let period_ended = now >= p.period_start.saturating_add(p.period_seconds);
    let spent = if period_ended { 0 } else { p.period_spent };
    let remaining_period = if p.period_cap > spent {
        p.period_cap - spent
    } else {
        0
    };
    Ok(PolicyStatus {
        paused: p.paused,
        revoked: p.revoked,
        expired: p.expires_at != 0 && now > p.expires_at,
        per_tx_cap: p.per_tx_cap,
        period_cap: p.period_cap,
        period_spent: spent,
        remaining_period,
        remaining_tx: p.per_tx_cap.min(remaining_period).min(p.balance),
        balance: p.balance,
        period_ends_at: if period_ended {
            now.saturating_add(p.period_seconds)
        } else {
            p.period_start.saturating_add(p.period_seconds)
        },
        expires_at: p.expires_at,
        spend_count: p.spend_count,
    })
}

pub fn get_policy(env: &Env, policy_id: u64) -> Result<Policy, Error> {
    load(env, policy_id)
}

pub fn list_policies(env: &Env, owner: Address) -> Vec<Policy> {
    let ids = index(env, &DataKey::OwnerPolicies(owner));
    let mut out = Vec::new(env);
    for id in ids.iter() {
        if let Ok(p) = load(env, id) {
            out.push_back(p);
        }
    }
    out
}

pub fn list_subject_policies(env: &Env, subject: Address) -> Vec<Policy> {
    let ids = index(env, &DataKey::SubjectPolicies(subject));
    let mut out = Vec::new(env);
    for id in ids.iter() {
        if let Ok(p) = load(env, id) {
            out.push_back(p);
        }
    }
    out
}

pub(crate) fn policy_owner(env: &Env, id: u64) -> Result<Address, Error> {
    Ok(load(env, id)?.owner)
}
