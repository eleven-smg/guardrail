use soroban_sdk::{Address, Env, Symbol};

/// Event topics are `(namespace, action, id)` so an indexer can filter with a
/// single `Symbol` prefix. Data payloads are stable and documented in README.
fn t(env: &Env, ns: &str, action: &str) -> (Symbol, Symbol) {
    (Symbol::new(env, ns), Symbol::new(env, action))
}

pub fn policy_created(env: &Env, id: u64, owner: &Address, subject: &Address, token: &Address) {
    let (a, b) = t(env, "policy", "created");
    env.events()
        .publish((a, b, id), (owner.clone(), subject.clone(), token.clone()));
}

pub fn policy_updated(env: &Env, id: u64, per_tx_cap: i128, period_cap: i128) {
    let (a, b) = t(env, "policy", "updated");
    env.events().publish((a, b, id), (per_tx_cap, period_cap));
}

pub fn policy_state(env: &Env, id: u64, action: &str, by: &Address) {
    let (a, b) = t(env, "policy", action);
    env.events().publish((a, b, id), by.clone());
}

pub fn policy_revoked(env: &Env, id: u64, owner: &Address, refunded: i128) {
    let (a, b) = t(env, "policy", "revoked");
    env.events().publish((a, b, id), (owner.clone(), refunded));
}

pub fn funded(env: &Env, id: u64, from: &Address, amount: i128, balance: i128) {
    let (a, b) = t(env, "policy", "funded");
    env.events()
        .publish((a, b, id), (from.clone(), amount, balance));
}

pub fn withdrawn(env: &Env, id: u64, to: &Address, amount: i128, balance: i128) {
    let (a, b) = t(env, "policy", "withdrawn");
    env.events()
        .publish((a, b, id), (to.clone(), amount, balance));
}

pub fn spent(
    env: &Env,
    id: u64,
    subject: &Address,
    merchant: &Address,
    amount: i128,
    remaining: i128,
) {
    let (a, b) = t(env, "policy", "spent");
    env.events().publish(
        (a, b, id),
        (subject.clone(), merchant.clone(), amount, remaining),
    );
}

pub fn plan_created(env: &Env, id: u64, merchant: &Address, price: i128, period: u64) {
    let (a, b) = t(env, "plan", "created");
    env.events()
        .publish((a, b, id), (merchant.clone(), price, period));
}

pub fn plan_updated(env: &Env, id: u64, price: i128, active: bool) {
    let (a, b) = t(env, "plan", "updated");
    env.events().publish((a, b, id), (price, active));
}

pub fn subscribed(env: &Env, id: u64, plan_id: u64, policy_id: u64, subscriber: &Address) {
    let (a, b) = t(env, "sub", "created");
    env.events()
        .publish((a, b, id), (plan_id, policy_id, subscriber.clone()));
}

pub fn subscription_state(env: &Env, id: u64, action: &str, by: &Address) {
    let (a, b) = t(env, "sub", action);
    env.events().publish((a, b, id), by.clone());
}

pub fn charged(
    env: &Env,
    id: u64,
    plan_id: u64,
    subscriber: &Address,
    amount: i128,
    next_charge_at: u64,
    remaining: i128,
) {
    let (a, b) = t(env, "sub", "charged");
    env.events().publish(
        (a, b, id),
        (
            plan_id,
            subscriber.clone(),
            amount,
            next_charge_at,
            remaining,
        ),
    );
}

pub fn admin_pause(env: &Env, admin: &Address, paused: bool) {
    let (a, b) = t(env, "admin", "pause");
    env.events().publish((a, b), (admin.clone(), paused));
}
