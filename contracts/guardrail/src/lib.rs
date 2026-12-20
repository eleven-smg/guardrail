#![no_std]
//! # Guardrail
//!
//! Programmable spending rules for Stellar smart accounts.
//!
//! An *owner* (parent, team lead, agent operator) creates a `Policy` for a
//! *subject* (child, teammate, AI agent). The policy is a vault: funds are held
//! by the contract and can only leave through `spend` (signed by the subject) or
//! `charge` (signed by a merchant on a subscription the subject pre-authorized),
//! and both paths run the exact same on-chain rule check.
//!
//! See `MAP.md` for the full design and `README.md` for usage.

mod errors;
mod events;
mod policy;
mod storage;
mod subscription;
mod types;

#[cfg(test)]
mod test;

use soroban_sdk::{contract, contractimpl, Address, Env, String, Symbol, Vec};

use crate::errors::Error;
use crate::storage::{bump_instance, DataKey};
use crate::types::{Plan, Policy, PolicyStatus, Stats, Subscription};

#[contract]
pub struct Guardrail;

#[contractimpl]
impl Guardrail {
    // ---------------------------------------------------------------- lifecycle

    #[constructor]
    pub fn __constructor(env: Env, admin: Address) {
        env.storage().instance().set(&DataKey::Admin, &admin);
        env.storage().instance().set(&DataKey::Paused, &false);
        bump_instance(&env);
    }

    pub fn version(env: Env) -> Symbol {
        Symbol::new(&env, "guardrail-1.0.0")
    }

    pub fn admin(env: Env) -> Address {
        env.storage()
            .instance()
            .get::<DataKey, Address>(&DataKey::Admin)
            .expect("admin not set")
    }

    /// Emergency stop for every spend and charge. Never blocks owner withdrawals
    /// or refunds — users can always get their money back.
    pub fn set_paused(env: Env, admin: Address, paused: bool) -> Result<(), Error> {
        admin.require_auth();
        bump_instance(&env);
        let stored = env
            .storage()
            .instance()
            .get::<DataKey, Address>(&DataKey::Admin)
            .ok_or(Error::NotAuthorized)?;
        if stored != admin {
            return Err(Error::NotAuthorized);
        }
        env.storage().instance().set(&DataKey::Paused, &paused);
        events::admin_pause(&env, &admin, paused);
        Ok(())
    }

    pub fn stats(env: Env) -> Stats {
        bump_instance(&env);
        let i = env.storage().instance();
        Stats {
            policies: i.get::<DataKey, u64>(&DataKey::PolicyCount).unwrap_or(0),
            plans: i.get::<DataKey, u64>(&DataKey::PlanCount).unwrap_or(0),
            subscriptions: i.get::<DataKey, u64>(&DataKey::SubCount).unwrap_or(0),
            volume: i.get::<DataKey, i128>(&DataKey::Volume).unwrap_or(0),
            paused: i.get::<DataKey, bool>(&DataKey::Paused).unwrap_or(false),
        }
    }

    // ------------------------------------------------------------------ policies

    #[allow(clippy::too_many_arguments)]
    pub fn create_policy(
        env: Env,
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
        policy::create_policy(
            &env,
            owner,
            subject,
            token,
            label,
            per_tx_cap,
            period_cap,
            period_seconds,
            allow_all_merchants,
            allowlist,
            expires_at,
        )
    }

    #[allow(clippy::too_many_arguments)]
    pub fn update_policy(
        env: Env,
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
        policy::update_policy(
            &env,
            owner,
            policy_id,
            label,
            per_tx_cap,
            period_cap,
            period_seconds,
            allow_all_merchants,
            allowlist,
            expires_at,
        )
    }

    pub fn pause_policy(env: Env, owner: Address, policy_id: u64) -> Result<(), Error> {
        policy::pause_policy(&env, owner, policy_id)
    }

    pub fn resume_policy(env: Env, owner: Address, policy_id: u64) -> Result<(), Error> {
        policy::resume_policy(&env, owner, policy_id)
    }

    pub fn revoke_policy(env: Env, owner: Address, policy_id: u64) -> Result<i128, Error> {
        policy::revoke_policy(&env, owner, policy_id)
    }

    pub fn fund_policy(
        env: Env,
        from: Address,
        policy_id: u64,
        amount: i128,
    ) -> Result<i128, Error> {
        policy::fund_policy(&env, from, policy_id, amount)
    }

    pub fn withdraw(env: Env, owner: Address, policy_id: u64, amount: i128) -> Result<i128, Error> {
        policy::withdraw(&env, owner, policy_id, amount)
    }

    /// The enforcement path: subject signs, contract checks the policy, funds move.
    pub fn spend(
        env: Env,
        subject: Address,
        policy_id: u64,
        merchant: Address,
        amount: i128,
    ) -> Result<i128, Error> {
        policy::spend(&env, subject, policy_id, merchant, amount)
    }

    pub fn can_spend(env: Env, policy_id: u64, merchant: Address, amount: i128) -> bool {
        policy::can_spend(&env, policy_id, merchant, amount)
    }

    pub fn policy_status(env: Env, policy_id: u64) -> Result<PolicyStatus, Error> {
        policy::policy_status(&env, policy_id)
    }

    pub fn get_policy(env: Env, policy_id: u64) -> Result<Policy, Error> {
        policy::get_policy(&env, policy_id)
    }

    pub fn list_policies(env: Env, owner: Address) -> Vec<Policy> {
        policy::list_policies(&env, owner)
    }

    pub fn list_subject_policies(env: Env, subject: Address) -> Vec<Policy> {
        policy::list_subject_policies(&env, subject)
    }

    // ------------------------------------------------------------- subscriptions

    pub fn create_plan(
        env: Env,
        merchant: Address,
        token: Address,
        name: String,
        price: i128,
        period_seconds: u64,
    ) -> Result<u64, Error> {
        subscription::create_plan(&env, merchant, token, name, price, period_seconds)
    }

    pub fn update_plan(
        env: Env,
        merchant: Address,
        plan_id: u64,
        price: i128,
        period_seconds: u64,
        active: bool,
    ) -> Result<(), Error> {
        subscription::update_plan(&env, merchant, plan_id, price, period_seconds, active)
    }

    pub fn subscribe(
        env: Env,
        subscriber: Address,
        plan_id: u64,
        policy_id: u64,
    ) -> Result<u64, Error> {
        subscription::subscribe(&env, subscriber, plan_id, policy_id)
    }

    pub fn charge(env: Env, merchant: Address, sub_id: u64) -> Result<i128, Error> {
        subscription::charge(&env, merchant, sub_id)
    }

    pub fn pause_subscription(env: Env, caller: Address, sub_id: u64) -> Result<(), Error> {
        subscription::pause_subscription(&env, caller, sub_id)
    }

    pub fn resume_subscription(env: Env, caller: Address, sub_id: u64) -> Result<(), Error> {
        subscription::resume_subscription(&env, caller, sub_id)
    }

    pub fn cancel_subscription(env: Env, caller: Address, sub_id: u64) -> Result<(), Error> {
        subscription::cancel_subscription(&env, caller, sub_id)
    }

    pub fn is_due(env: Env, sub_id: u64) -> bool {
        subscription::is_due(&env, sub_id)
    }

    pub fn get_plan(env: Env, plan_id: u64) -> Result<Plan, Error> {
        subscription::get_plan(&env, plan_id)
    }

    pub fn get_subscription(env: Env, sub_id: u64) -> Result<Subscription, Error> {
        subscription::get_subscription(&env, sub_id)
    }

    pub fn list_plans(env: Env, merchant: Address) -> Vec<Plan> {
        subscription::list_plans(&env, merchant)
    }

    pub fn list_subscriptions(env: Env, subscriber: Address) -> Vec<Subscription> {
        subscription::list_subscriptions(&env, subscriber)
    }

    pub fn list_plan_subs(env: Env, plan_id: u64) -> Vec<Subscription> {
        subscription::list_plan_subs(&env, plan_id)
    }
}
