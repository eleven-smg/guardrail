#![no_std]
//! # dUSDC — demo USDC for Guardrail
//!
//! A minimal SEP-41 token with one extra entrypoint: `faucet(to)`. Anyone who
//! controls `to` can mint themselves a fixed amount every 60 seconds. That makes
//! the Guardrail demo self-serve from a static web page — no server, no secrets
//! in the bundle, no Circle USDC rate limits.
//!
//! **Testnet only. Not Circle USDC. No monetary value.**
//!
//! Guardrail itself is token-agnostic: it speaks SEP-41, so the same policy code
//! works with the real USDC Stellar Asset Contract (verified in `scripts/`).

use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, symbol_short, Address, Env, String, Symbol,
};

const DAY_IN_LEDGERS: u32 = 17_280;
const BUMP_THRESHOLD: u32 = 30 * DAY_IN_LEDGERS;
const BUMP_EXTEND: u32 = 120 * DAY_IN_LEDGERS;
/// One faucet drip every 60 seconds per address.
pub const FAUCET_COOLDOWN: u64 = 60;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    NotAdmin = 1,
    InvalidAmount = 2,
    InsufficientBalance = 3,
    InsufficientAllowance = 4,
    FaucetCooldown = 5,
    NegativeNotAllowed = 6,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Key {
    Admin,
    Decimals,
    Name,
    Symbol,
    FaucetAmount,
    TotalSupply,
    Balance(Address),
    Allowance(Address, Address),
    LastFaucet(Address),
}

#[cfg(test)]
mod test;

#[contract]
pub struct DUsdc;

fn read_i128(env: &Env, key: &Key) -> i128 {
    env.storage().persistent().get(key).unwrap_or(0)
}

fn write_balance(env: &Env, who: &Address, amount: i128) {
    let key = Key::Balance(who.clone());
    env.storage().persistent().set(&key, &amount);
    env.storage()
        .persistent()
        .extend_ttl(&key, BUMP_THRESHOLD, BUMP_EXTEND);
}

fn move_balance(env: &Env, from: &Address, to: &Address, amount: i128) -> Result<(), Error> {
    if amount < 0 {
        return Err(Error::NegativeNotAllowed);
    }
    if amount == 0 {
        return Ok(());
    }
    let from_balance = read_i128(env, &Key::Balance(from.clone()));
    if from_balance < amount {
        return Err(Error::InsufficientBalance);
    }
    write_balance(env, from, from_balance - amount);
    let to_balance = read_i128(env, &Key::Balance(to.clone()));
    write_balance(env, to, to_balance + amount);
    env.events()
        .publish((symbol_short!("transfer"), from.clone(), to.clone()), amount);
    Ok(())
}

#[contractimpl]
impl DUsdc {
    #[constructor]
    pub fn __constructor(
        env: Env,
        admin: Address,
        name: String,
        symbol: Symbol,
        decimals: u32,
        faucet_amount: i128,
    ) {
        env.storage().instance().set(&Key::Admin, &admin);
        env.storage().instance().set(&Key::Name, &name);
        env.storage().instance().set(&Key::Symbol, &symbol);
        env.storage().instance().set(&Key::Decimals, &decimals);
        env.storage()
            .instance()
            .set(&Key::FaucetAmount, &faucet_amount);
        env.storage().instance().set(&Key::TotalSupply, &0i128);
        env.storage()
            .instance()
            .extend_ttl(BUMP_THRESHOLD, BUMP_EXTEND);
    }

    // ------------------------------------------------------------------ SEP-41

    pub fn name(env: Env) -> String {
        env.storage().instance().get(&Key::Name).unwrap()
    }

    pub fn symbol(env: Env) -> Symbol {
        env.storage().instance().get(&Key::Symbol).unwrap()
    }

    pub fn decimals(env: Env) -> u32 {
        env.storage().instance().get(&Key::Decimals).unwrap_or(7)
    }

    pub fn total_supply(env: Env) -> i128 {
        env.storage()
            .instance()
            .get(&Key::TotalSupply)
            .unwrap_or(0)
    }

    pub fn balance(env: Env, id: Address) -> i128 {
        read_i128(&env, &Key::Balance(id))
    }

    pub fn allowance(env: Env, from: Address, spender: Address) -> i128 {
        read_i128(&env, &Key::Allowance(from, spender))
    }

    pub fn approve(
        env: Env,
        from: Address,
        spender: Address,
        amount: i128,
        expiration_ledger: u32,
    ) -> Result<(), Error> {
        from.require_auth();
        if amount < 0 {
            return Err(Error::NegativeNotAllowed);
        }
        let _ = expiration_ledger;
        let key = Key::Allowance(from.clone(), spender.clone());
        env.storage().persistent().set(&key, &amount);
        env.storage()
            .persistent()
            .extend_ttl(&key, BUMP_THRESHOLD, BUMP_EXTEND);
        env.events().publish(
            (symbol_short!("approve"), from, spender),
            amount,
        );
        Ok(())
    }

    pub fn transfer(env: Env, from: Address, to: Address, amount: i128) -> Result<(), Error> {
        from.require_auth();
        move_balance(&env, &from, &to, amount)
    }

    pub fn transfer_from(
        env: Env,
        spender: Address,
        from: Address,
        to: Address,
        amount: i128,
    ) -> Result<(), Error> {
        spender.require_auth();
        if amount < 0 {
            return Err(Error::NegativeNotAllowed);
        }
        let key = Key::Allowance(from.clone(), spender.clone());
        let allowed = read_i128(&env, &key);
        if allowed < amount {
            return Err(Error::InsufficientAllowance);
        }
        env.storage().persistent().set(&key, &(allowed - amount));
        move_balance(&env, &from, &to, amount)
    }

    pub fn burn(env: Env, from: Address, amount: i128) -> Result<(), Error> {
        from.require_auth();
        if amount < 0 {
            return Err(Error::NegativeNotAllowed);
        }
        let bal = read_i128(&env, &Key::Balance(from.clone()));
        if bal < amount {
            return Err(Error::InsufficientBalance);
        }
        write_balance(&env, &from, bal - amount);
        let supply = Self::total_supply(env.clone());
        env.storage()
            .instance()
            .set(&Key::TotalSupply, &(supply - amount));
        env.events()
            .publish((symbol_short!("burn"), from), amount);
        Ok(())
    }

    // ------------------------------------------------------------------- admin

    pub fn mint(env: Env, to: Address, amount: i128) -> Result<(), Error> {
        let admin: Address = env
            .storage()
            .instance()
            .get(&Key::Admin)
            .ok_or(Error::NotAdmin)?;
        admin.require_auth();
        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        let bal = read_i128(&env, &Key::Balance(to.clone()));
        write_balance(&env, &to, bal + amount);
        let supply = Self::total_supply(env.clone());
        env.storage()
            .instance()
            .set(&Key::TotalSupply, &(supply + amount));
        env.events().publish((symbol_short!("mint"), to), amount);
        Ok(())
    }

    pub fn faucet_amount(env: Env) -> i128 {
        env.storage()
            .instance()
            .get(&Key::FaucetAmount)
            .unwrap_or(0)
    }

    /// Self-serve test funds. Requires the recipient's signature and is
    /// rate-limited per address.
    pub fn faucet(env: Env, to: Address) -> Result<i128, Error> {
        to.require_auth();
        let now = env.ledger().timestamp();
        let last: u64 = env
            .storage()
            .persistent()
            .get(&Key::LastFaucet(to.clone()))
            .unwrap_or(0);
        if last != 0 && now < last + FAUCET_COOLDOWN {
            return Err(Error::FaucetCooldown);
        }
        env.storage()
            .persistent()
            .set(&Key::LastFaucet(to.clone()), &now);
        let key = Key::LastFaucet(to.clone());
        env.storage()
            .persistent()
            .extend_ttl(&key, BUMP_THRESHOLD, BUMP_EXTEND);

        let amount: i128 = env
            .storage()
            .instance()
            .get(&Key::FaucetAmount)
            .unwrap_or(0);
        let bal = read_i128(&env, &Key::Balance(to.clone()));
        write_balance(&env, &to, bal + amount);
        let supply = Self::total_supply(env.clone());
        env.storage()
            .instance()
            .set(&Key::TotalSupply, &(supply + amount));
        env.events()
            .publish((symbol_short!("faucet"), to), amount);
        Ok(amount)
    }
}
