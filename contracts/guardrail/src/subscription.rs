use soroban_sdk::{Address, Env, String, Vec};

use crate::errors::Error;
use crate::events;
use crate::policy;
use crate::storage::{bump, bump_instance, next_count, DataKey, MAX_PERIOD, MIN_PERIOD};
use crate::types::{Plan, Subscription};

fn load_plan(env: &Env, id: u64) -> Result<Plan, Error> {
    env.storage()
        .persistent()
        .get::<DataKey, Plan>(&DataKey::Plan(id))
        .ok_or(Error::PlanNotFound)
}

fn save_plan(env: &Env, p: &Plan) {
    env.storage().persistent().set(&DataKey::Plan(p.id), p);
    bump(env, &DataKey::Plan(p.id));
    bump(env, &DataKey::MerchantPlans(p.merchant.clone()));
}

fn load_sub(env: &Env, id: u64) -> Result<Subscription, Error> {
    env.storage()
        .persistent()
        .get::<DataKey, Subscription>(&DataKey::Sub(id))
        .ok_or(Error::SubscriptionNotFound)
}

fn save_sub(env: &Env, s: &Subscription) {
    env.storage().persistent().set(&DataKey::Sub(s.id), s);
    bump(env, &DataKey::Sub(s.id));
    bump(env, &DataKey::SubscriberSubs(s.subscriber.clone()));
    bump(env, &DataKey::PlanSubs(s.plan_id));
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

fn check_period(period_seconds: u64) -> Result<(), Error> {
    if period_seconds < MIN_PERIOD || period_seconds > MAX_PERIOD {
        return Err(Error::InvalidPeriod);
    }
    Ok(())
}

pub fn create_plan(
    env: &Env,
    merchant: Address,
    token: Address,
    name: String,
    price: i128,
    period_seconds: u64,
) -> Result<u64, Error> {
    merchant.require_auth();
    bump_instance(env);
    if price <= 0 {
        return Err(Error::InvalidAmount);
    }
    check_period(period_seconds)?;

    let id = next_count(env, &DataKey::PlanCount);
    let plan = Plan {
        id,
        merchant: merchant.clone(),
        token: token.clone(),
        name,
        price,
        period_seconds,
        active: true,
        subscriber_count: 0,
        created_at: env.ledger().timestamp(),
    };
    save_plan(env, &plan);
    push_index(env, DataKey::MerchantPlans(merchant.clone()), id);
    events::plan_created(env, id, &merchant, price, period_seconds);
    Ok(id)
}

pub fn update_plan(
    env: &Env,
    merchant: Address,
    plan_id: u64,
    price: i128,
    period_seconds: u64,
    active: bool,
) -> Result<(), Error> {
    merchant.require_auth();
    bump_instance(env);
    let mut plan = load_plan(env, plan_id)?;
    if plan.merchant != merchant {
        return Err(Error::NotAuthorized);
    }
    if price <= 0 {
        return Err(Error::InvalidAmount);
    }
    check_period(period_seconds)?;
    plan.price = price;
    plan.period_seconds = period_seconds;
    plan.active = active;
    save_plan(env, &plan);
    events::plan_updated(env, plan_id, price, active);
    Ok(())
}

/// Subscriber opts in. The linked policy must already permit this merchant and
/// price, otherwise the subscription could never charge — we reject it upfront.
pub fn subscribe(
    env: &Env,
    subscriber: Address,
    plan_id: u64,
    policy_id: u64,
) -> Result<u64, Error> {
    subscriber.require_auth();
    bump_instance(env);

    let plan = load_plan(env, plan_id)?;
    if !plan.active {
        return Err(Error::PlanInactive);
    }
    let p = policy::get_policy(env, policy_id)?;
    if p.revoked {
        return Err(Error::PolicyRevoked);
    }
    if p.paused {
        return Err(Error::PolicyPaused);
    }
    if p.token != plan.token {
        return Err(Error::TokenMismatch);
    }
    if p.owner != subscriber && p.subject != subscriber {
        return Err(Error::NotSubscriber);
    }
    if !policy::allowed(&p, &plan.merchant) {
        return Err(Error::MerchantNotAllowed);
    }
    if plan.price > p.per_tx_cap {
        return Err(Error::OverPerTxCap);
    }
    if plan.price > p.period_cap {
        return Err(Error::OverPeriodCap);
    }

    // One active subscription per (policy, plan) pair.
    let existing = index(env, &DataKey::PlanSubs(plan_id));
    for sid in existing.iter() {
        if let Ok(s) = load_sub(env, sid) {
            if s.policy_id == policy_id && s.active {
                return Err(Error::AlreadySubscribed);
            }
        }
    }

    let now = env.ledger().timestamp();
    let id = next_count(env, &DataKey::SubCount);
    let sub = Subscription {
        id,
        plan_id,
        policy_id,
        subscriber: subscriber.clone(),
        merchant: plan.merchant.clone(),
        token: plan.token.clone(),
        amount: plan.price,
        active: true,
        paused: false,
        last_charged_at: 0,
        // Billed at signup, then every `period_seconds`.
        next_charge_at: now,
        charge_count: 0,
        total_charged: 0,
        created_at: now,
    };
    save_sub(env, &sub);
    push_index(env, DataKey::SubscriberSubs(subscriber.clone()), id);
    push_index(env, DataKey::PlanSubs(plan.id), id);

    let mut plan = plan;
    plan.subscriber_count += 1;
    save_plan(env, &plan);

    events::subscribed(env, id, plan_id, policy_id, &subscriber);
    Ok(id)
}

/// Merchant pulls the next period's payment. Fully policy-gated and atomic:
/// if any rule rejects, no funds move and the tx reverts.
pub fn charge(env: &Env, merchant: Address, sub_id: u64) -> Result<i128, Error> {
    merchant.require_auth();
    bump_instance(env);

    let mut sub = load_sub(env, sub_id)?;
    if sub.merchant != merchant {
        return Err(Error::NotAuthorized);
    }
    if !sub.active {
        return Err(Error::SubscriptionInactive);
    }
    if sub.paused {
        return Err(Error::SubscriptionPaused);
    }
    let plan = load_plan(env, sub.plan_id)?;
    if !plan.active {
        return Err(Error::PlanInactive);
    }
    let now = env.ledger().timestamp();
    if now < sub.next_charge_at {
        return Err(Error::NotDue);
    }

    // Current plan price is what gets charged, so a merchant cannot silently
    // raise the price past the policy's caps.
    let amount = plan.price;
    let remaining = policy::apply_spend(env, sub.policy_id, &sub.merchant, amount)?;

    sub.amount = amount;
    sub.last_charged_at = now;
    sub.next_charge_at = now.saturating_add(plan.period_seconds);
    sub.charge_count += 1;
    sub.total_charged = sub.total_charged.saturating_add(amount);
    save_sub(env, &sub);

    events::charged(
        env,
        sub_id,
        sub.plan_id,
        &sub.subscriber,
        amount,
        sub.next_charge_at,
        remaining,
    );
    Ok(remaining)
}

fn authorize(env: &Env, sub: &Subscription, caller: &Address) -> Result<(), Error> {
    caller.require_auth();
    let owner = policy::policy_owner(env, sub.policy_id)?;
    if *caller != sub.subscriber && *caller != owner {
        return Err(Error::NotSubscriber);
    }
    Ok(())
}

pub fn pause_subscription(env: &Env, caller: Address, sub_id: u64) -> Result<(), Error> {
    bump_instance(env);
    let mut sub = load_sub(env, sub_id)?;
    authorize(env, &sub, &caller)?;
    if !sub.active {
        return Err(Error::SubscriptionInactive);
    }
    sub.paused = true;
    save_sub(env, &sub);
    events::subscription_state(env, sub_id, "paused", &caller);
    Ok(())
}

pub fn resume_subscription(env: &Env, caller: Address, sub_id: u64) -> Result<(), Error> {
    bump_instance(env);
    let mut sub = load_sub(env, sub_id)?;
    authorize(env, &sub, &caller)?;
    if !sub.active {
        return Err(Error::SubscriptionInactive);
    }
    sub.paused = false;
    let now = env.ledger().timestamp();
    if sub.next_charge_at < now {
        sub.next_charge_at = now;
    }
    save_sub(env, &sub);
    events::subscription_state(env, sub_id, "resumed", &caller);
    Ok(())
}

pub fn cancel_subscription(env: &Env, caller: Address, sub_id: u64) -> Result<(), Error> {
    bump_instance(env);
    let mut sub = load_sub(env, sub_id)?;
    authorize(env, &sub, &caller)?;
    if !sub.active {
        return Err(Error::SubscriptionInactive);
    }
    sub.active = false;
    sub.paused = false;
    save_sub(env, &sub);
    events::subscription_state(env, sub_id, "cancelled", &caller);
    Ok(())
}

pub fn is_due(env: &Env, sub_id: u64) -> bool {
    match load_sub(env, sub_id) {
        Ok(s) => s.active && !s.paused && env.ledger().timestamp() >= s.next_charge_at,
        Err(_) => false,
    }
}

pub fn get_plan(env: &Env, plan_id: u64) -> Result<Plan, Error> {
    load_plan(env, plan_id)
}

pub fn get_subscription(env: &Env, sub_id: u64) -> Result<Subscription, Error> {
    load_sub(env, sub_id)
}

pub fn list_plans(env: &Env, merchant: Address) -> Vec<Plan> {
    let ids = index(env, &DataKey::MerchantPlans(merchant));
    let mut out = Vec::new(env);
    for id in ids.iter() {
        if let Ok(p) = load_plan(env, id) {
            out.push_back(p);
        }
    }
    out
}

pub fn list_subscriptions(env: &Env, subscriber: Address) -> Vec<Subscription> {
    let ids = index(env, &DataKey::SubscriberSubs(subscriber));
    let mut out = Vec::new(env);
    for id in ids.iter() {
        if let Ok(s) = load_sub(env, id) {
            out.push_back(s);
        }
    }
    out
}

pub fn list_plan_subs(env: &Env, plan_id: u64) -> Vec<Subscription> {
    let ids = index(env, &DataKey::PlanSubs(plan_id));
    let mut out = Vec::new(env);
    for id in ids.iter() {
        if let Ok(s) = load_sub(env, id) {
            out.push_back(s);
        }
    }
    out
}
