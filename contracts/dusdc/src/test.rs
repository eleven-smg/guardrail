use soroban_sdk::{
    testutils::{Address as _, Ledger as _},
    Address, Env, String, Symbol,
};

use crate::{DUsdc, DUsdcClient, Error, FAUCET_COOLDOWN};

const USDC: i128 = 10_000_000;

fn setup<'a>() -> (Env, DUsdcClient<'a>, Address) {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(1_700_000_000);
    let admin = Address::generate(&env);
    let id = env.register(
        DUsdc,
        (
            admin.clone(),
            String::from_str(&env, "Guardrail Demo USDC"),
            Symbol::new(&env, "dUSDC"),
            7u32,
            10_000 * USDC,
        ),
    );
    let client = DUsdcClient::new(&env, &id);
    (env, client, admin)
}

#[test]
fn metadata() {
    let (_env, client, _admin) = setup();
    assert_eq!(client.decimals(), 7);
    assert_eq!(client.symbol(), Symbol::new(&_env, "dUSDC"));
    assert_eq!(client.total_supply(), 0);
    assert_eq!(client.faucet_amount(), 10_000 * USDC);
}

#[test]
fn faucet_mints_to_caller_with_cooldown() {
    let (env, client, _admin) = setup();
    let alice = Address::generate(&env);
    let minted = client.faucet(&alice);
    assert_eq!(minted, 10_000 * USDC);
    assert_eq!(client.balance(&alice), 10_000 * USDC);
    assert_eq!(client.total_supply(), 10_000 * USDC);

    let err = client.try_faucet(&alice);
    assert!(matches!(err, Err(Ok(Error::FaucetCooldown))));

    env.ledger().set_timestamp(env.ledger().timestamp() + FAUCET_COOLDOWN);
    client.faucet(&alice);
    assert_eq!(client.balance(&alice), 20_000 * USDC);
}

#[test]
fn transfer_moves_balance() {
    let (env, client, _admin) = setup();
    let alice = Address::generate(&env);
    let bob = Address::generate(&env);
    client.faucet(&alice);
    client.transfer(&alice, &bob, &(250 * USDC));
    assert_eq!(client.balance(&alice), 9_750 * USDC);
    assert_eq!(client.balance(&bob), 250 * USDC);
}

#[test]
fn transfer_rejects_insufficient_balance() {
    let (env, client, _admin) = setup();
    let alice = Address::generate(&env);
    let bob = Address::generate(&env);
    client.faucet(&alice);
    let res = client.try_transfer(&alice, &bob, &(10_001 * USDC));
    assert!(matches!(res, Err(Ok(Error::InsufficientBalance))));
    let res = client.try_transfer(&alice, &bob, &(-1));
    assert!(matches!(res, Err(Ok(Error::NegativeNotAllowed))));
}

#[test]
fn approve_and_transfer_from() {
    let (env, client, _admin) = setup();
    let alice = Address::generate(&env);
    let spender = Address::generate(&env);
    let bob = Address::generate(&env);
    client.faucet(&alice);
    client.approve(&alice, &spender, &(300 * USDC), &1000);
    assert_eq!(client.allowance(&alice, &spender), 300 * USDC);
    client.transfer_from(&spender, &alice, &bob, &(120 * USDC));
    assert_eq!(client.balance(&bob), 120 * USDC);
    assert_eq!(client.allowance(&alice, &spender), 180 * USDC);

    let res = client.try_transfer_from(&spender, &alice, &bob, &(181 * USDC));
    assert!(matches!(res, Err(Ok(Error::InsufficientAllowance))));
}

#[test]
fn admin_mint_and_burn() {
    let (env, client, _admin) = setup();
    let alice = Address::generate(&env);
    client.mint(&alice, &(500 * USDC));
    assert_eq!(client.balance(&alice), 500 * USDC);
    assert_eq!(client.total_supply(), 500 * USDC);
    client.burn(&alice, &(200 * USDC));
    assert_eq!(client.balance(&alice), 300 * USDC);
    assert_eq!(client.total_supply(), 300 * USDC);
}
