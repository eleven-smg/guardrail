import { useState } from 'react';

import { formatDate, shortAddr } from '@guardrail/sdk';

import { PageHeader, type View } from '../components/Layout';
import { Badge, Button, Card, CopyButton, Icon, toast, useConfirm } from '../components/ui';
import { useChainData } from '../lib/chain';
import { config } from '../lib/config';
import { resetDemo } from '../lib/seed';
import { useDemoState } from '../lib/store';

const ERROR_TABLE: [number, string, string][] = [
  [1, 'NotAuthorized', 'Caller signed for an address that does not own the resource.'],
  [2, 'PolicyNotFound', 'No policy exists with that id.'],
  [3, 'PlanNotFound', 'No merchant plan exists with that id.'],
  [4, 'SubscriptionNotFound', 'No subscription exists with that id.'],
  [5, 'InvalidAmount', 'Amount must be strictly positive.'],
  [6, 'InvalidCaps', 'Caps must be positive and the per-purchase cap cannot exceed the period budget.'],
  [7, 'InvalidPeriod', 'Period must be 1 hour–366 days; expiry must be in the future.'],
  [8, 'PolicyPaused', 'Owner paused this policy — spending is blocked until resumed.'],
  [9, 'PolicyRevoked', 'Policy was revoked permanently.'],
  [10, 'PolicyExpired', 'Policy passed its expiry date.'],
  [11, 'OverPerTxCap', 'Purchase is above the per-purchase cap.'],
  [12, 'OverPeriodCap', 'Purchase would exceed the budget left in this period.'],
  [13, 'MerchantNotAllowed', 'Merchant is not on this policy’s allowlist.'],
  [14, 'InsufficientBalance', 'The policy vault does not hold enough test USDC.'],
  [15, 'NotPolicyOwner', 'Only the owner can perform this action.'],
  [16, 'TokenMismatch', 'The plan and the policy use different tokens.'],
  [17, 'SubscriptionInactive', 'This subscription was cancelled and cannot be charged again.'],
  [18, 'SubscriptionPaused', 'Resume the subscription before charging.'],
  [19, 'NotDue', 'The next charge date has not arrived. Merchants cannot bill early.'],
  [20, 'PlanInactive', 'The merchant disabled this plan.'],
  [21, 'AlreadyRevoked', 'This policy was already revoked.'],
  [22, 'NotSubscriber', 'Only the subscriber or the policy owner can change this subscription.'],
  [23, 'ContractPaused', 'Admin kill-switch is engaged. Withdraw and revoke still work.'],
  [24, 'AlreadySubscribed', 'An active subscription already exists for this policy and plan.'],
];

export function About({ onNavigate }: { onNavigate?: (v: View) => void }) {
  const state = useDemoState();
  const data = useChainData();
  const confirm = useConfirm();
  const [resetting, setResetting] = useState(false);

  async function handleReset() {
    const ok = await confirm({
      title: 'Reset demo and clear browser keys?',
      body: 'This clears the local keys and session history stored in this browser. On-chain policies and subscriptions remain on testnet but become orphaned because nobody has their keys anymore.',
      confirmLabel: 'Reset demo',
      danger: true,
    });
    if (!ok) return;
    setResetting(true);
    try {
      await resetDemo();
      window.location.hash = '#/';
      toast.success('Demo reset', 'Browser keys and session history cleared.');
    } catch (err) {
      toast.error('Could not reset the demo', (err as Error)?.message ?? String(err));
    } finally {
      setResetting(false);
    }
  }

  return (
    <>
      <PageHeader
        title="About Guardrail"
        subtitle="A consumer-grade policy engine for on-chain money: allowances, budgets, merchant allowlists, subscriptions and instant revoke."
        badge={<Badge tone="accent">v1.0.0</Badge>}
      />

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-5">
          <h3 className="text-[14px] font-bold">Deployed on Stellar testnet</h3>
          <p className="mt-1 text-[12px] leading-relaxed text-mist">
            The app talks directly to Soroban RPC — there is no backend that could censor a rule. Every number on
            screen is read from these contracts.
          </p>
          <div className="mt-4 space-y-3">
            <ContractRow label="Guardrail policy engine" id={config.contractId} />
            <ContractRow label="Test USDC (TUSD) · TUSD" id={config.tokenId} note="Purpose-built SEP-41 token with an open faucet. Testnet only, no real value." />
          </div>
          <div className="mt-4 grid grid-cols-2 gap-3 text-[12px]">
            <div className="rounded-2xl border border-line bg-ink-900/60 p-3">
              <div className="label">Network</div>
              <div className="mt-1 font-semibold">Stellar Testnet</div>
              <div className="mt-0.5 font-mono text-[10.5px] text-mist-dim">{config.networkPassphrase}</div>
            </div>
            <div className="rounded-2xl border border-line bg-ink-900/60 p-3">
              <div className="label">Deployed</div>
              <div className="mt-1 font-semibold">{config.deployedAt ? formatDate(Math.floor(new Date(config.deployedAt).getTime() / 1000)) : '—'}</div>
              <div className="mt-0.5 text-[10.5px] text-mist-dim">contract version guardrail-1.0.0</div>
            </div>
          </div>
        </Card>

        <Card className="p-5">
          <h3 className="text-[14px] font-bold">Session state</h3>
          <p className="mt-1 text-[12px] leading-relaxed text-mist">
            Judge Mode generates four throwaway ed25519 keys in your browser and funds them from testnet Friendbot.
            Nothing is shared with a server.
          </p>
          <div className="mt-4">
            {Object.values(state.actors)
              .filter(Boolean)
              .map((a) => (
                <div key={a!.id} className="flex items-center justify-between gap-3 border-b border-line/60 py-2 last:border-0">
                  <div className="min-w-0">
                    <div className="text-[12.5px] font-semibold">
                      {a!.emoji} {a!.name}
                    </div>
                    <div className="text-[11px] text-mist-dim">{a!.role}</div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {data.balances[a!.id] !== undefined && (
                      <span className="text-[11.5px] text-mist-dim">{Number(data.balances[a!.id]) / 1e7} TUSD</span>
                    )}
                    <a href={config.explorerAccount(a!.address)} target="_blank" rel="noreferrer" className="font-mono text-[11px] text-cyan hover:underline">
                      {shortAddr(a!.address, 4)} ↗
                    </a>
                  </div>
                </div>
              ))}
          </div>
          <div className="mt-3 rounded-2xl border border-warn/20 bg-warn/[0.05] px-3 py-2.5 text-[11.5px] leading-relaxed text-warn">
            <b>Test USDC (TUSD)</b> is a purpose-built token for this demo, not real USDC. Secret keys live in
            localStorage for this browser only and can be reset at any time.
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] leading-snug text-mist-dim">
              Clears local keys and session history; on-chain policies remain but are orphaned.
            </span>
            <Button variant="danger" size="sm" loading={resetting} onClick={handleReset}>
              Reset demo / clear browser keys
            </Button>
          </div>
          {onNavigate && (
            <div className="mt-3 flex gap-2">
              <Button variant="ghost" size="sm" onClick={() => onNavigate('dashboard')}>Policies</Button>
              <Button variant="ghost" size="sm" onClick={() => onNavigate('activity')}>Activity</Button>
            </div>
          )}
        </Card>

        <Card className="p-5 lg:col-span-2">
          <h3 className="text-[14px] font-bold">How enforcement works</h3>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            {[
              ['1', 'Vault per policy', 'The owner funds a vault owned by the contract. Spending moves funds vault → merchant inside one atomic call.'],
              ['2', 'Ordered checks', 'Every spend is validated in a fixed order: contract pause → revoked → paused → expiry → amount > 0 → per-tx cap → allowlist → period cap → vault balance. The first failure returns its error code.'],
              ['3', 'Pull subscriptions', 'A merchant charges a subscriber at most once per period. The charge reuses the same policy validation, so a price hike above the cap is rejected.'],
            ].map(([n, title, body]) => (
              <div key={n} className="rounded-2xl border border-line bg-ink-900/50 p-4">
                <div className="grid h-7 w-7 place-items-center rounded-lg bg-gradient-to-br from-accent to-cyan text-[12px] font-bold text-white">{n}</div>
                <div className="mt-2 text-[13px] font-bold">{title}</div>
                <p className="mt-1 text-[12px] leading-relaxed text-mist">{body}</p>
              </div>
            ))}
          </div>
        </Card>

        <Card className="p-5 lg:col-span-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[14px] font-bold">Contract error codes</h3>
            <span className="chip">stable public API</span>
          </div>
          <p className="mt-1 text-[12px] text-mist">
            Soroban rejects over-limit transactions during simulation, so the app shows the contract error instead
            of a failed transaction hash.
          </p>
          <div className="mt-3 grid gap-x-6 gap-y-1.5 sm:grid-cols-2 xl:grid-cols-3">
            {ERROR_TABLE.map(([code, name, hint]) => (
              <div key={code} className="flex items-start gap-2 border-b border-line/50 py-1.5">
                <span className="mt-0.5 w-6 shrink-0 rounded-md border border-line bg-ink-800 text-center font-mono text-[10.5px] text-mist">{code}</span>
                <div className="min-w-0">
                  <div className="font-mono text-[11.5px] font-semibold text-chalk">{name}</div>
                  <div className="text-[11px] leading-snug text-mist-dim">{hint}</div>
                </div>
              </div>
            ))}
          </div>
        </Card>

        <Card className="p-5 lg:col-span-2">
          <h3 className="text-[14px] font-bold">Roadmap</h3>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[
              ['Now', 'On-chain policies, subscriptions, vaults, instant revoke, embedded demo signer.'],
              ['Next', 'Freighter / Wallet Kit adapters behind the WalletAdapter interface; passkey signers.'],
              ['Later', 'Recurring charge keeper with fee-bump sponsorship; indexer REST API; multi-asset vaults.'],
              ['Never', 'Custody of user funds or real-money operation without audits. Testnet only.'],
            ].map(([k, v]) => (
              <div key={k} className="rounded-2xl border border-line bg-ink-900/50 p-3">
                <div className="label">{k}</div>
                <p className="mt-1 text-[12px] leading-relaxed text-mist">{v}</p>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </>
  );
}

function ContractRow({ label, id, note }: { label: string; id: string; note?: string }) {
  return (
    <div className="rounded-2xl border border-line bg-ink-900/60 p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px] font-semibold">{label}</span>
        <a href={config.explorerContract(id)} target="_blank" rel="noreferrer" className="text-[11px] text-cyan hover:underline">
          Explorer ↗
        </a>
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-2">
        <CopyButton value={id} label={id || 'not deployed'} className="!text-[11px]" />
      </div>
      {note && <p className="mt-1.5 text-[11px] leading-snug text-mist-dim">{note}</p>}
    </div>
  );
}
