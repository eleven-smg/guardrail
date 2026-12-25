use soroban_sdk::{testutils::{Address as _, Ledger}, token, Address, Env, String, Vec};

use crate::errors::Error;
use crate::types::{Policy, PolicyStatus};
use crate::{Guardrail, GuardrailClient};

const HOUR: u64 = 3_600;
const WEEK: u64 = 7 * 86_400;
const MONTH: u64 = 30 * 86_400;
const USDC: i128 = 10_000_000; // 7 decimals

struct Setup<'a> {
    env: Env,
    client: GuardrailClient<'a>,
    contract: Address,
    admin: Address,
    owner: Address,
    subject: Address,
    merchant: Address,
    other: Address,
    token: Address,
    token_admin: token::StellarAssetClient<'a>,
}

fn setup<'a>() -> Setup<'a> {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(1_700_000_000);

    let admin = Address::generate(&env);
    let contract = env.register(Guardrail, (&admin,));
    let client = GuardrailClient::new(&env, &contract);

    let owner = Address::generate(&env);
    let subject = Address::generate(&env);
    let merchant = Address::generate(&env);
    let other = Address::generate(&env);

    let sac = env.register_stellar_asset_contract_v2(admin.clone());
    let token = sac.address();
    let token_admin = token::StellarAssetClient::new(&env, &token);
    token_admin.mint(&owner, &(1_000 * USDC));
    token_admin.mint(&other, &(1_000 * USDC));

    Setup {
        env,
        client,
        contract,
        admin,
        owner,
        subject,
        merchant,
        other,
        token,
        token_admin,
    }
}

fn allowlist(env: &Env, merchants: &[&Address]) -> Vec<Address> {
    let mut v = Vec::new(env);
    for m in merchants {
        v.push_back((*m).clone());
    }
    v
}

/// Creates a $10/week policy with a $10 per-tx cap, DemoShop-only.
fn create_default_policy(s: &Setup) -> u64 {
    s.client.create_policy(
        &s.owner,
        &s.subject,
        &s.token,
        &String::from_str(&s.env, "Maya — weekly allowance"),
        &(10 * USDC),
        &(10 * USDC),
        &WEEK,
        &false,
        &allowlist(&s.env, &[&s.merchant]),
        &0,
    )
}

fn advance(env: &Env, seconds: u64) {
    let now = env.ledger().timestamp();
    env.ledger().set_timestamp(now + seconds);
}

macro_rules! assert_err {
    ($expr:expr, $err:expr) => {
        match $expr {
            Err(Ok(e)) => assert_eq!(e, $err, "unexpected error code"),
            other => panic!("expected {:?}, got {:?}", $err, other),
        }
    };
}

// ------------------------------------------------------------------ lifecycle

#[test]
fn version_and_admin() {
    let s = setup();
    assert_eq!(
        s.client.version(),
        soroban_sdk::String::from_str(&s.env, "guardrail-1.0.0")
    );
    assert_eq!(s.client.admin(), s.admin);
}

#[test]
fn stats_start_at_zero() {
    let s = setup();
    let st = s.client.stats();
    assert_eq!(st.policies, 0);
    assert_eq!(st.plans, 0);
    assert_eq!(st.subscriptions, 0);
    assert_eq!(st.volume, 0);
    assert!(!st.paused);
}

// -------------------------------------------------------------- policy create

#[test]
fn create_policy_persists_fields() {
    let s = setup();
    let id = create_default_policy(&s);
    let p = s.client.get_policy(&id);
    assert_eq!(p.id, id);
    assert_eq!(p.owner, s.owner);
    assert_eq!(p.subject, s.subject);
    assert_eq!(p.token, s.token);
    assert_eq!(p.per_tx_cap, 10 * USDC);
    assert_eq!(p.period_cap, 10 * USDC);
    assert_eq!(p.period_seconds, WEEK);
    assert_eq!(p.allowlist.len(), 1);
    assert!(!p.allow_all_merchants);
    assert!(!p.paused);
    assert!(!p.revoked);
    assert_eq!(p.balance, 0);
}

#[test]
fn create_policy_rejects_bad_caps() {
    let s = setup();
    // per_tx > period
    assert_err!(
        s.client.try_create_policy(
            &s.owner,
            &s.subject,
            &s.token,
            &String::from_str(&s.env, "bad"),
            &(20 * USDC),
            &(10 * USDC),
            &WEEK,
            &true,
            &allowlist(&s.env, &[]),
            &0
        ),
        Error::InvalidCaps
    );
    // zero cap
    assert_err!(
        s.client.try_create_policy(
            &s.owner,
            &s.subject,
            &s.token,
            &String::from_str(&s.env, "bad"),
            &0,
            &(10 * USDC),
            &WEEK,
            &true,
            &allowlist(&s.env, &[]),
            &0
        ),
        Error::InvalidCaps
    );
}

#[test]
fn create_policy_rejects_bad_period_and_expiry() {
    let s = setup();
    assert_err!(
        s.client.try_create_policy(
            &s.owner,
            &s.subject,
            &s.token,
            &String::from_str(&s.env, "bad"),
            &USDC,
            &USDC,
            &60, // shorter than 1h
            &true,
            &allowlist(&s.env, &[]),
            &0
        ),
        Error::InvalidPeriod
    );
    let past = s.env.ledger().timestamp() - 1;
    assert_err!(
        s.client.try_create_policy(
            &s.owner,
            &s.subject,
            &s.token,
            &String::from_str(&s.env, "bad"),
            &USDC,
            &USDC,
            &WEEK,
            &true,
            &allowlist(&s.env, &[]),
            &past
        ),
        Error::InvalidPeriod
    );
}

#[test]
fn create_policy_requires_allowlist_when_not_allow_all() {
    let s = setup();
    assert_err!(
        s.client.try_create_policy(
            &s.owner,
            &s.subject,
            &s.token,
            &String::from_str(&s.env, "bad"),
            &USDC,
            &USDC,
            &WEEK,
            &false,
            &allowlist(&s.env, &[]),
            &0
        ),
        Error::MerchantNotAllowed
    );
}

#[test]
fn create_policy_requires_owner_auth() {
    let env = Env::default();
    env.ledger().set_timestamp(1_700_000_000);
    let admin = Address::generate(&env);
    let contract = env.register(Guardrail, (&admin,));
    let client = GuardrailClient::new(&env, &contract);
    let owner = Address::generate(&env);
    let subject = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(admin.clone());
    let res = client.try_create_policy(
        &owner,
        &subject,
        &sac.address(),
        &String::from_str(&env, "no auth"),
        &USDC,
        &USDC,
        &WEEK,
        &true,
        &Vec::new(&env),
        &0,
    );
    assert!(res.is_err());
}

// ------------------------------------------------------------ funding & vault

#[test]
fn fund_and_withdraw() {
    let s = setup();
    let id = create_default_policy(&s);
    let bal = s.client.fund_policy(&s.owner, &id, &(50 * USDC));
    assert_eq!(bal, 50 * USDC);
    assert_eq!(s.client.get_policy(&id).balance, 50 * USDC);

    let left = s.client.withdraw(&s.owner, &id, &(20 * USDC));
    assert_eq!(left, 30 * USDC);

    let tok = token::Client::new(&s.env, &s.token);
    assert_eq!(tok.balance(&s.owner), 1_000 * USDC - 30 * USDC);
}

#[test]
fn anyone_can_fund_a_policy() {
    let s = setup();
    let id = create_default_policy(&s);
    s.client.fund_policy(&s.other, &id, &(25 * USDC));
    assert_eq!(s.client.get_policy(&id).balance, 25 * USDC);
}

#[test]
fn withdraw_rejects_non_owner() {
    let s = setup();
    let id = create_default_policy(&s);
    s.client.fund_policy(&s.owner, &id, &(10 * USDC));
    assert_err!(
        s.client.try_withdraw(&s.other, &id, &USDC),
        Error::NotPolicyOwner
    );
}

#[test]
fn withdraw_rejects_over_balance() {
    let s = setup();
    let id = create_default_policy(&s);
    s.client.fund_policy(&s.owner, &id, &(5 * USDC));
    assert_err!(
        s.client.try_withdraw(&s.owner, &id, &(6 * USDC)),
        Error::InsufficientBalance
    );
}

// ------------------------------------------------------------------- spending

#[test]
fn spend_within_cap_succeeds_and_transfers() {
    let s = setup();
    let id = create_default_policy(&s);
    s.client.fund_policy(&s.owner, &id, &(30 * USDC));

    let remaining = s.client.spend(&s.subject, &id, &s.merchant, &(7 * USDC));
    assert_eq!(remaining, 3 * USDC);

    let tok = token::Client::new(&s.env, &s.token);
    assert_eq!(tok.balance(&s.merchant), 7 * USDC);
    assert_eq!(tok.balance(&s.contract), 23 * USDC);

    let p = s.client.get_policy(&id);
    assert_eq!(p.period_spent, 7 * USDC);
    assert_eq!(p.total_spent, 7 * USDC);
    assert_eq!(p.spend_count, 1);
    assert_eq!(p.balance, 23 * USDC);
}

#[test]
fn spend_over_per_tx_cap_rejected() {
    let s = setup();
    let id = create_default_policy(&s);
    s.client.fund_policy(&s.owner, &id, &(30 * USDC));
    assert_err!(
        s.client.try_spend(&s.subject, &id, &s.merchant, &(10 * USDC + 1)),
        Error::OverPerTxCap
    );
    assert_eq!(s.client.get_policy(&id).balance, 30 * USDC);
}

#[test]
fn spend_over_period_cap_rejected_on_second_tx() {
    let s = setup();
    let id = create_default_policy(&s);
    s.client.fund_policy(&s.owner, &id, &(30 * USDC));
    s.client.spend(&s.subject, &id, &s.merchant, &(6 * USDC));
    // 6 + 6 = 12 > 10 weekly cap
    assert_err!(
        s.client.try_spend(&s.subject, &id, &s.merchant, &(6 * USDC)),
        Error::OverPeriodCap
    );
    // exactly to the cap is fine
    let rem = s.client.spend(&s.subject, &id, &s.merchant, &(4 * USDC));
    assert_eq!(rem, 0);
}

#[test]
fn spend_at_non_allowlisted_merchant_rejected() {
    let s = setup();
    let id = create_default_policy(&s);
    s.client.fund_policy(&s.owner, &id, &(30 * USDC));
    assert_err!(
        s.client.try_spend(&s.subject, &id, &s.other, &USDC),
        Error::MerchantNotAllowed
    );
}

#[test]
fn spend_after_expiry_rejected() {
    let s = setup();
    let expiry = s.env.ledger().timestamp() + WEEK;
    let id = s.client.create_policy(
        &s.owner,
        &s.subject,
        &s.token,
        &String::from_str(&s.env, "summer only"),
        &(10 * USDC),
        &(10 * USDC),
        &WEEK,
        &false,
        &allowlist(&s.env, &[&s.merchant]),
        &expiry,
    );
    s.client.fund_policy(&s.owner, &id, &(30 * USDC));
    advance(&s.env, WEEK + 1);
    assert_err!(
        s.client.try_spend(&s.subject, &id, &s.merchant, &USDC),
        Error::PolicyExpired
    );
    assert!(s.client.policy_status(&id).expired);
}

#[test]
fn paused_policy_blocks_spend_until_resumed() {
    let s = setup();
    let id = create_default_policy(&s);
    s.client.fund_policy(&s.owner, &id, &(30 * USDC));
    s.client.pause_policy(&s.owner, &id);
    assert_err!(
        s.client.try_spend(&s.subject, &id, &s.merchant, &USDC),
        Error::PolicyPaused
    );
    s.client.resume_policy(&s.owner, &id);
    s.client.spend(&s.subject, &id, &s.merchant, &USDC);
}

#[test]
fn revoked_policy_is_terminal_and_refunds() {
    let s = setup();
    let id = create_default_policy(&s);
    s.client.fund_policy(&s.owner, &id, &(30 * USDC));
    s.client.spend(&s.subject, &id, &s.merchant, &(7 * USDC));

    let refunded = s.client.revoke_policy(&s.owner, &id);
    assert_eq!(refunded, 23 * USDC);
    let tok = token::Client::new(&s.env, &s.token);
    assert_eq!(tok.balance(&s.owner), 993 * USDC);

    assert_err!(
        s.client.try_spend(&s.subject, &id, &s.merchant, &USDC),
        Error::PolicyRevoked
    );
    assert_err!(
        s.client.try_revoke_policy(&s.owner, &id),
        Error::AlreadyRevoked
    );
    // cannot resume a revoked policy
    assert_err!(
        s.client.try_resume_policy(&s.owner, &id),
        Error::PolicyRevoked
    );
    assert_eq!(s.client.get_policy(&id).balance, 0);
}

#[test]
fn insufficient_vault_balance_rejected() {
    let s = setup();
    let id = create_default_policy(&s);
    s.client.fund_policy(&s.owner, &id, &(3 * USDC));
    assert_err!(
        s.client.try_spend(&s.subject, &id, &s.merchant, &(5 * USDC)),
        Error::InsufficientBalance
    );
}

#[test]
fn zero_and_negative_amounts_rejected() {
    let s = setup();
    let id = create_default_policy(&s);
    s.client.fund_policy(&s.owner, &id, &(30 * USDC));
    assert_err!(
        s.client.try_spend(&s.subject, &id, &s.merchant, &0),
        Error::InvalidAmount
    );
    assert_err!(
        s.client.try_spend(&s.subject, &id, &s.merchant, &-USDC),
        Error::InvalidAmount
    );
    assert_err!(
        s.client.try_fund_policy(&s.owner, &id, &0),
        Error::InvalidAmount
    );
}

#[test]
fn period_rollover_resets_spent_budget() {
    let s = setup();
    let id = create_default_policy(&s);
    s.client.fund_policy(&s.owner, &id, &(100 * USDC));
    s.client.spend(&s.subject, &id, &s.merchant, &(10 * USDC));
    assert_err!(
        s.client.try_spend(&s.subject, &id, &s.merchant, &USDC),
        Error::OverPeriodCap
    );

    advance(&s.env, WEEK);
    let p = s.client.get_policy(&id);
    assert_eq!(p.period_spent, 10 * USDC, "storage untouched until next spend");

    let st = s.client.policy_status(&id);
    assert_eq!(st.remaining_period, 10 * USDC, "view rolls over");
    assert_eq!(st.period_spent, 0);

    s.client.spend(&s.subject, &id, &s.merchant, &(10 * USDC));
    let p = s.client.get_policy(&id);
    assert_eq!(p.period_spent, 10 * USDC);
    assert_eq!(p.period_start, s.env.ledger().timestamp());
    assert_eq!(p.total_spent, 20 * USDC);
}

#[test]
fn another_subject_cannot_spend_from_policy() {
    let s = setup();
    let id = create_default_policy(&s);
    s.client.fund_policy(&s.owner, &id, &(30 * USDC));
    assert_err!(
        s.client.try_spend(&s.other, &id, &s.merchant, &USDC),
        Error::NotAuthorized
    );
}

#[test]
fn allow_all_merchants_policy() {
    let s = setup();
    let id = s.client.create_policy(
        &s.owner,
        &s.subject,
        &s.token,
        &String::from_str(&s.env, "agent budget"),
        &(2 * USDC),
        &(20 * USDC),
        &MONTH,
        &true,
        &allowlist(&s.env, &[]),
        &0,
    );
    s.client.fund_policy(&s.owner, &id, &(20 * USDC));
    s.client.spend(&s.subject, &id, &s.other, &(2 * USDC));
}

#[test]
fn can_spend_mirrors_contract_rules() {
    let s = setup();
    let id = create_default_policy(&s);
    assert!(!s.client.can_spend(&id, &s.merchant, &USDC), "no vault balance");
    s.client.fund_policy(&s.owner, &id, &(30 * USDC));
    assert!(s.client.can_spend(&id, &s.merchant, &USDC));
    assert!(!s.client.can_spend(&id, &s.merchant, &(11 * USDC)));
    assert!(!s.client.can_spend(&id, &s.other, &USDC));
    s.client.pause_policy(&s.owner, &id);
    assert!(!s.client.can_spend(&id, &s.merchant, &USDC));
}

#[test]
fn policy_status_reports_limits() {
    let s = setup();
    let id = create_default_policy(&s);
    s.client.fund_policy(&s.owner, &id, &(7 * USDC));
    s.client.spend(&s.subject, &id, &s.merchant, &(2 * USDC));
    let st: PolicyStatus = s.client.policy_status(&id);
    assert_eq!(st.per_tx_cap, 10 * USDC);
    assert_eq!(st.period_cap, 10 * USDC);
    assert_eq!(st.period_spent, 2 * USDC);
    assert_eq!(st.remaining_period, 8 * USDC);
    // per-tx headroom is also bounded by what is left in the vault
    assert_eq!(st.remaining_tx, 5 * USDC);
    assert_eq!(st.balance, 5 * USDC);
    assert_eq!(st.period_ends_at, s.env.ledger().timestamp() + WEEK);
    assert!(!st.paused && !st.revoked && !st.expired);
}

#[test]
fn update_policy_changes_rules() {
    let s = setup();
    let id = create_default_policy(&s);
    s.client.fund_policy(&s.owner, &id, &(100 * USDC));
    s.client.update_policy(
        &s.owner,
        &id,
        &String::from_str(&s.env, "Maya — bigger"),
        &(25 * USDC),
        &(100 * USDC),
        &MONTH,
        &true,
        &allowlist(&s.env, &[]),
        &0,
    );
    let p = s.client.get_policy(&id);
    assert_eq!(p.per_tx_cap, 25 * USDC);
    assert_eq!(p.period_cap, 100 * USDC);
    assert_eq!(p.period_seconds, MONTH);
    assert!(p.allow_all_merchants);
    s.client.spend(&s.subject, &id, &s.other, &(20 * USDC));
}

#[test]
fn non_owner_cannot_mutate_policy() {
    let s = setup();
    let id = create_default_policy(&s);
    assert_err!(
        s.client.try_pause_policy(&s.other, &id),
        Error::NotPolicyOwner
    );
    assert_err!(
        s.client.try_update_policy(
            &s.other,
            &id,
            &String::from_str(&s.env, "hijack"),
            &(1 * USDC),
            &(1 * USDC),
            &WEEK,
            &true,
            &allowlist(&s.env, &[]),
            &0
        ),
        Error::NotPolicyOwner
    );
}

#[test]
fn policies_are_isolated() {
    let s = setup();
    let a = create_default_policy(&s);
    let b = s.client.create_policy(
        &s.owner,
        &s.other,
        &s.token,
        &String::from_str(&s.env, "second subject"),
        &(5 * USDC),
        &(5 * USDC),
        &WEEK,
        &false,
        &allowlist(&s.env, &[&s.merchant]),
        &0,
    );
    s.client.fund_policy(&s.owner, &a, &(10 * USDC));
    s.client.fund_policy(&s.owner, &b, &(5 * USDC));
    s.client.spend(&s.subject, &a, &s.merchant, &(10 * USDC));
    // b untouched
    assert_eq!(s.client.get_policy(&b).balance, 5 * USDC);
    assert_eq!(s.client.get_policy(&b).period_spent, 0);
    // subject of a cannot spend b
    assert_err!(
        s.client.try_spend(&s.subject, &b, &s.merchant, &USDC),
        Error::NotAuthorized
    );
}

#[test]
fn list_policies_by_owner_and_subject() {
    let s = setup();
    let a = create_default_policy(&s);
    let b = s.client.create_policy(
        &s.owner,
        &s.subject,
        &s.token,
        &String::from_str(&s.env, "second"),
        &(5 * USDC),
        &(5 * USDC),
        &WEEK,
        &true,
        &allowlist(&s.env, &[]),
        &0,
    );
    let by_owner = s.client.list_policies(&s.owner);
    assert_eq!(by_owner.len(), 2);
    let mut ids: Vec<u64> = Vec::new(&s.env);
    for p in by_owner.iter() {
        ids.push_back(p.id);
    }
    assert!(ids.contains(&a) && ids.contains(&b));
    assert_eq!(s.client.list_subject_policies(&s.subject).len(), 2);
    assert_eq!(s.client.list_subject_policies(&s.other).len(), 0);
}

// -------------------------------------------------------------- global pause

#[test]
fn admin_pause_blocks_spend_but_not_withdraw() {
    let s = setup();
    let id = create_default_policy(&s);
    s.client.fund_policy(&s.owner, &id, &(20 * USDC));
    s.client.set_paused(&s.admin, &true);
    // Global pause must block spending even with sufficient balance
    assert_err!(
        s.client.try_spend(&s.subject, &id, &s.merchant, &USDC),
        Error::ContractPaused
    );
    // Withdraw while paused: should succeed and return remaining
    let left = s.client.withdraw(&s.owner, &id, &(5 * USDC));
    assert_eq!(left, 15 * USDC);
    s.client.set_paused(&s.admin, &false);
    s.client.spend(&s.subject, &id, &s.merchant, &USDC);
}

#[test]
fn only_admin_can_pause_contract() {
    let s = setup();
    assert_err!(
        s.client.try_set_paused(&s.owner, &true),
        Error::NotAuthorized
    );
}

// -------------------------------------------------------------- subscriptions

fn create_plan(s: &Setup) -> u64 {
    s.client.create_plan(
        &s.merchant,
        &s.token,
        &String::from_str(&s.env, "DemoShop Pro"),
        &(5 * USDC),
        &MONTH,
    )
}

#[test]
fn subscription_charge_flow() {
    let s = setup();
    let id = create_default_policy(&s);
    s.client.fund_policy(&s.owner, &id, &(30 * USDC));
    let plan = create_plan(&s);
    let sub = s.client.subscribe(&s.owner, &plan, &id);

    let sub_obj = s.client.get_subscription(&sub);
    assert!(sub_obj.active && !sub_obj.paused);
    assert_eq!(sub_obj.charge_count, 0);
    assert!(s.client.is_due(&sub));

    let remaining = s.client.charge(&s.merchant, &sub);
    assert_eq!(remaining, 5 * USDC);

    let sub_obj = s.client.get_subscription(&sub);
    assert_eq!(sub_obj.charge_count, 1);
    assert_eq!(sub_obj.total_charged, 5 * USDC);
    assert_eq!(
        sub_obj.next_charge_at,
        s.env.ledger().timestamp() + MONTH
    );

    let tok = token::Client::new(&s.env, &s.token);
    assert_eq!(tok.balance(&s.merchant), 5 * USDC);
    // the charge is a normal policy spend
    assert_eq!(s.client.get_policy(&id).period_spent, 5 * USDC);
    assert!(!s.client.is_due(&sub));
}

#[test]
fn subscription_second_charge_not_due() {
    let s = setup();
    let id = create_default_policy(&s);
    s.client.fund_policy(&s.owner, &id, &(30 * USDC));
    let plan = create_plan(&s);
    let sub = s.client.subscribe(&s.owner, &plan, &id);
    s.client.charge(&s.merchant, &sub);
    assert_err!(s.client.try_charge(&s.merchant, &sub), Error::NotDue);

    advance(&s.env, MONTH);
    assert!(s.client.is_due(&sub));
    s.client.charge(&s.merchant, &sub);
    assert_eq!(s.client.get_subscription(&sub).charge_count, 2);
}

#[test]
fn subscription_charge_respects_per_tx_cap_after_price_hike() {
    let s = setup();
    let id = create_default_policy(&s); // $10 per tx
    s.client.fund_policy(&s.owner, &id, &(50 * USDC));
    let plan = create_plan(&s); // $5
    let sub = s.client.subscribe(&s.owner, &plan, &id);
    // merchant triples the price
    s.client.update_plan(&s.merchant, &plan, &(30 * USDC), &MONTH, &true);
    assert_err!(
        s.client.try_charge(&s.merchant, &sub),
        Error::OverPerTxCap
    );
    assert_eq!(s.client.get_subscription(&sub).charge_count, 0);
}

#[test]
fn subscription_charge_respects_policy_period_cap() {
    let s = setup();
    // policy period_cap=10; create plan with DAY period (86_400s = 1 day);
    // subscribe, charge (spent 5), spend 5 (spent 10 = default cap = policy cap),
    // advance DAY (still within WEEK policy period - no rollover),
    // then assert OverPeriodCap on a second charge of 5 (5 remaining + 5 new = 10 = cap,
    // but the check is >= cap so it should fail).
    let id = s.client.create_policy(
        &s.owner,
        &s.subject,
        &s.token,
        &String::from_str(&s.env, "Maya — weekly allowance"),
        &(10 * USDC),
        &(10 * USDC),
        &WEEK,
        &false,
        &allowlist(&s.env, &[&s.merchant]),
        &0,
    );
    s.client.fund_policy(&s.owner, &id, &(50 * USDC));
    // create a plan with DAY period (86_400s = 1 day in ledger units)
    let plan = s.client.create_plan(
        &s.merchant,
        &s.token,
        &String::from_str(&s.env, "Daily plan"),
        &(5 * USDC),
        &86_400,  // 1 day
    );
    let sub = s.client.subscribe(&s.owner, &plan, &id);
    s.client.charge(&s.merchant, &sub);
    // drain the weekly budget manually
    s.client.spend(&s.subject, &id, &s.merchant, &(5 * USDC));
    // advance by DAY (still within the WEEK policy period - no rollover)
    advance(&s.env, 86_400);
    // still within the same weekly policy period, so a second charge of 5 should
    // exceed the remaining period cap (10 - 5 = 5 remaining; 5 more = cap boundary,
    // assert_err! triggers OverPeriodCap).
    assert_err!(
        s.client.try_charge(&s.merchant, &sub),
        Error::OverPeriodCap
    );
}

#[test]
fn subscription_charge_blocked_when_policy_paused() {
    let s = setup();
    let id = create_default_policy(&s);
    s.client.fund_policy(&s.owner, &id, &(30 * USDC));
    let plan = create_plan(&s);
    let sub = s.client.subscribe(&s.owner, &plan, &id);
    s.client.pause_policy(&s.owner, &id);
    assert_err!(
        s.client.try_charge(&s.merchant, &sub),
        Error::PolicyPaused
    );
    s.client.resume_policy(&s.owner, &id);
    s.client.charge(&s.merchant, &sub);
}

#[test]
fn subscription_pause_and_cancel() {
    let s = setup();
    let id = create_default_policy(&s);
    s.client.fund_policy(&s.owner, &id, &(30 * USDC));
    let plan = create_plan(&s);
    let sub = s.client.subscribe(&s.owner, &plan, &id);

    s.client.pause_subscription(&s.owner, &sub);
    assert!(!s.client.is_due(&sub));
    assert_err!(
        s.client.try_charge(&s.merchant, &sub),
        Error::SubscriptionPaused
    );

    s.client.resume_subscription(&s.owner, &sub);
    s.client.charge(&s.merchant, &sub);

    s.client.cancel_subscription(&s.owner, &sub);
    assert_err!(
        s.client.try_charge(&s.merchant, &sub),
        Error::SubscriptionInactive
    );
    assert_err!(
        s.client.try_cancel_subscription(&s.owner, &sub),
        Error::SubscriptionInactive
    );
    // cannot resume a cancelled subscription
    assert_err!(
        s.client.try_resume_subscription(&s.owner, &sub),
        Error::SubscriptionInactive
    );
}

#[test]
fn policy_owner_can_cancel_subscription() {
    let s = setup();
    let id = create_default_policy(&s);
    s.client.fund_policy(&s.owner, &id, &(30 * USDC));
    let plan = create_plan(&s);
    // the *subject* subscribes; the owner can still kill it
    let sub = s.client.subscribe(&s.subject, &plan, &id);
    s.client.cancel_subscription(&s.owner, &sub);
    assert!(!s.client.get_subscription(&sub).active);
}

#[test]
fn stranger_cannot_charge_or_cancel() {
    let s = setup();
    let id = create_default_policy(&s);
    s.client.fund_policy(&s.owner, &id, &(30 * USDC));
    let plan = create_plan(&s);
    let sub = s.client.subscribe(&s.owner, &plan, &id);
    assert_err!(
        s.client.try_charge(&s.other, &sub),
        Error::NotAuthorized
    );
    assert_err!(
        s.client.try_cancel_subscription(&s.other, &sub),
        Error::NotSubscriber
    );
}

#[test]
fn subscribe_rejects_token_mismatch() {
    let s = setup();
    let id = create_default_policy(&s);
    let other_sac = s.env.register_stellar_asset_contract_v2(s.admin.clone());
    let plan = s.client.create_plan(
        &s.merchant,
        &other_sac.address(),
        &String::from_str(&s.env, "wrong token"),
        &USDC,
        &MONTH,
    );
    assert_err!(
        s.client.try_subscribe(&s.owner, &plan, &id),
        Error::TokenMismatch
    );
}

#[test]
fn subscribe_rejects_merchant_not_on_policy() {
    let s = setup();
    let id = create_default_policy(&s);
    let plan = s.client.create_plan(
        &s.other,
        &s.token,
        &String::from_str(&s.env, "other shop"),
        &USDC,
        &MONTH,
    );
    assert_err!(
        s.client.try_subscribe(&s.owner, &plan, &id),
        Error::MerchantNotAllowed
    );
}

#[test]
fn subscribe_rejects_price_above_per_tx_cap() {
    let s = setup();
    let id = create_default_policy(&s); // $10 per tx
    let plan = s.client.create_plan(
        &s.merchant,
        &s.token,
        &String::from_str(&s.env, "too expensive"),
        &(15 * USDC),
        &MONTH,
    );
    assert_err!(
        s.client.try_subscribe(&s.owner, &plan, &id),
        Error::OverPerTxCap
    );
}

#[test]
fn subscribe_rejects_duplicate_active_subscription() {
    let s = setup();
    let id = create_default_policy(&s);
    let plan = create_plan(&s);
    s.client.subscribe(&s.owner, &plan, &id);
    assert_err!(
        s.client.try_subscribe(&s.owner, &plan, &id),
        Error::AlreadySubscribed
    );
}

#[test]
fn subscribe_rejects_stranger_policy() {
    let s = setup();
    let id = create_default_policy(&s);
    let plan = create_plan(&s);
    assert_err!(
        s.client.try_subscribe(&s.other, &plan, &id),
        Error::NotSubscriber
    );
}

#[test]
fn inactive_plan_cannot_be_subscribed_or_charged() {
    let s = setup();
    let id = create_default_policy(&s);
    s.client.fund_policy(&s.owner, &id, &(30 * USDC));
    let plan = create_plan(&s);
    let sub = s.client.subscribe(&s.owner, &plan, &id);
    s.client
        .update_plan(&s.merchant, &plan, &(5 * USDC), &MONTH, &false);
    assert_err!(
        s.client.try_charge(&s.merchant, &sub),
        Error::PlanInactive
    );
    assert_err!(
        s.client.try_subscribe(&s.owner, &plan, &id),
        Error::PlanInactive
    );
}

#[test]
fn stats_track_volume_and_counts() {
    let s = setup();
    // period_cap=20 allows 7+5=12 without OverPeriodCap (create_default_policy uses 10)
    let id = s.client.create_policy(
        &s.owner,
        &s.subject,
        &s.token,
        &String::from_str(&s.env, "Maya — weekly allowance"),
        &(10 * USDC),
        &(20 * USDC),  // period_cap=20
        &WEEK,
        &false,
        &allowlist(&s.env, &[&s.merchant]),
        &0,
    );
    s.client.fund_policy(&s.owner, &id, &(50 * USDC));
    s.client.spend(&s.subject, &id, &s.merchant, &(7 * USDC));
    let plan = create_plan(&s);
    let sub = s.client.subscribe(&s.owner, &plan, &id);
    s.client.charge(&s.merchant, &sub);

    let st = s.client.stats();
    assert_eq!(st.policies, 1);
    assert_eq!(st.plans, 1);
    assert_eq!(st.subscriptions, 1);
    assert_eq!(st.volume, 12 * USDC);
}

#[test]
fn subscription_listings() {
    let s = setup();
    let id = create_default_policy(&s);
    s.client.fund_policy(&s.owner, &id, &(50 * USDC));
    let plan = create_plan(&s);
    let sub = s.client.subscribe(&s.owner, &plan, &id);
    assert_eq!(s.client.list_plans(&s.merchant).len(), 1);
    assert_eq!(s.client.list_subscriptions(&s.owner).len(), 1);
    assert_eq!(s.client.list_plan_subs(&plan).len(), 1);
    assert_eq!(s.client.get_plan(&plan).subscriber_count, 1);
    assert_eq!(s.client.list_subscriptions(&s.other).len(), 0);
    assert_eq!(s.client.get_subscription(&sub).plan_id, plan);
}
