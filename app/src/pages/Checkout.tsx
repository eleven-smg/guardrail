import { useEffect, useMemo, useRef, useState } from 'react';

import {
  STROOPS_PER_UNIT,
  formatMoney,
  shortAddr,
  toStroops,
  type Policy,
} from '@guardrail/sdk';

import { PageHeader, type View } from '../components/Layout';
import {
  Badge,
  Button,
  Card,
  CopyButton,
  Field,
  Icon,
  Input,
  InfoRow,
  Select,
  TxLink,
} from '../components/ui';
import { explainTxError, guardrail, notifyTxError, refreshSoon, runTx, useChainData } from '../lib/chain';
import { store, useDemoState, type Actor, type ActorId } from '../lib/store';
import { toast } from '../components/ui';

type Verdict =
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'allowed'; remaining: bigint; perTxCap: bigint }
  | { kind: 'blocked'; code?: number; name: string; message: string; hint: string };

export function Checkout({ onNavigate }: { onNavigate: (v: View) => void }) {
  const state = useDemoState();
  const data = useChainData();
  const [merchantId, setMerchantId] = useState('demo');
  const [amount, setAmount] = useState('8');
  const [policyId, setPolicyId] = useState<string>('');
  const [verdict, setVerdict] = useState<Verdict>({ kind: 'idle' });
  const [busy, setBusy] = useState(false);

  const merchant = state.merchants.find((m) => m.id === merchantId) ?? state.merchants[0];
  const spenders = (['kid', 'agent'] as ActorId[]).map((id) => state.actors[id]).filter(Boolean) as Actor[];
  const spender: Actor | undefined =
    state.actors[state.activeActor] && ['kid', 'agent'].includes(state.activeActor)
      ? state.actors[state.activeActor]
      : spenders[0];

  const policies = useMemo(
    () => data.policies.filter((p) => spender && p.subject === spender.address && !p.revoked),
    [data.policies, spender],
  );
  const selected: Policy | undefined = policies.find((p) => p.id.toString() === policyId) ?? policies[0];
  const checkSeq = useRef(0);

  // Any change to what is being paid (spender, policy, merchant, amount) invalidates the previous verdict.
  useEffect(() => {
    checkSeq.current += 1;
    setVerdict({ kind: 'idle' });
  }, [selected?.id, merchantId, amount]);

  const allowlistBlockedMerchant = useMemo(() => {
    if (!selected || selected.allowAllMerchants) return undefined;
    const blocked = state.merchants.filter((m) => !selected.allowlist.includes(m.address));
    return blocked.find((m) => m.id === 'corner') ?? blocked[0];
  }, [selected, state.merchants]);

  const amountStroops = (() => {
    try {
      return toStroops(amount || '0');
    } catch {
      return 0n;
    }
  })();

  function chooseSpender(id: ActorId) {
    store.setActive(id);
    setPolicyId('');
    setVerdict({ kind: 'idle' });
  }

  async function check() {
    if (!selected || !merchant || !spender || amountStroops <= 0n) {
      toast.error('Missing details', 'Pick a policy, a merchant and a positive amount.');
      return;
    }
    const seq = ++checkSeq.current;
    setVerdict({ kind: 'checking' });
    try {
      const [canSpend, status] = await Promise.all([
        guardrail.canSpend(selected.id, merchant.address, amountStroops, spender.address),
        guardrail.getPolicyStatus(selected.id, spender.address),
      ]);
      if (seq !== checkSeq.current) return;
      if (canSpend) {
        setVerdict({ kind: 'allowed', remaining: status.remainingPeriod, perTxCap: status.perTxCap });
      } else {
        // Ask the chain why: simulate the real spend to get the contract error code.
        try {
          await guardrail.prepareSpend(selected.id, spender.address, merchant.address, amountStroops);
          if (seq !== checkSeq.current) return;
          setVerdict({ kind: 'allowed', remaining: status.remainingPeriod, perTxCap: status.perTxCap });
        } catch (err) {
          if (seq !== checkSeq.current) return;
          const info = explainTxError(err);
          if (info.code > 0) {
            setVerdict({ kind: 'blocked', code: info.code, name: info.name, message: info.message, hint: info.hint });
          } else {
            // Not a contract rejection (network / account / simulation transport error).
            toast.error(info.message, info.hint);
            setVerdict({ kind: 'idle' });
          }
        }
      }
    } catch (err) {
      if (seq !== checkSeq.current) return;
      const info = explainTxError(err);
      toast.error(info.message, info.hint);
      setVerdict({ kind: 'idle' });
    }
  }

  async function pay() {
    if (!selected || !merchant || !spender || amountStroops <= 0n) return;
    setBusy(true);
    try {
      const res = await runTx(
        () => guardrail.prepareSpend(selected.id, spender.address, merchant.address, amountStroops),
        spender,
        {
          actorId: spender.id,
          kind: 'spend',
          title: 'Purchase approved',
          detail: `${merchant.name} · ${selected.label}`,
          amount: formatMoney(amountStroops, 'USDC'),
          policyId: selected.id.toString(),
          merchantId: merchant.id,
        },
      );
      toast.success(
        'Payment settled on-chain',
        `${formatMoney(amountStroops, 'USDC')} moved from the policy vault to ${merchant.name}.`,
        res.hash,
      );
      setVerdict({ kind: 'idle' });
      await refreshSoon();
    } catch (err) {
      notifyTxError(err);
      setVerdict({ kind: 'idle' });
      await refreshSoon(300);
    } finally {
      setBusy(false);
    }
  }

  if (!spender) return null;

  return (
    <>
      <PageHeader
        title="Checkout"
        subtitle="Pay as the teen or the AI agent. The contract decides — the app only asks."
        badge={<Badge tone="accent">Try to break it</Badge>}
        actions={
          <div className="flex items-center gap-2">
            <Select
              value={spender.id}
              onChange={(e) => chooseSpender(e.target.value as ActorId)}
              className="!w-auto !py-2 text-[13px]"
            >
              {spenders.map((s) => (
                <option key={s.id} value={s.id}>
                  Pay as {s.name}
                </option>
              ))}
            </Select>
          </div>
        }
      />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-4">
          <Card className="p-4">
            <div className="label mb-2.5">Buy from</div>
            <div className="grid gap-2 sm:grid-cols-2">
              {state.merchants.map((m) => {
                const on = m.id === merchant?.id;
                const approved = selected?.allowAllMerchants || selected?.allowlist.includes(m.address);
                return (
                  <button
                    key={m.id}
                    onClick={() => {
                      setMerchantId(m.id);
                      setVerdict({ kind: 'idle' });
                    }}
                    className={`flex items-center gap-2.5 rounded-2xl border px-3 py-2.5 text-left transition ${
                      on ? 'border-accent/60 bg-accent/10' : 'border-line hover:border-line-strong hover:bg-ink-800/50'
                    }`}
                  >
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-line bg-ink-900 text-base">
                      {m.emoji}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-semibold">{m.name}</span>
                      <span className="block truncate text-[10.5px] text-mist-dim">{m.note}</span>
                    </span>
                    {selected && (
                      <span className={`h-2 w-2 shrink-0 rounded-full ${approved ? 'bg-good' : 'bg-bad'}`} title={approved ? 'On the allowlist' : 'Not allowed'} />
                    )}
                  </button>
                );
              })}
            </div>
          </Card>

          <Card className="p-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Amount (test USDC)" hint={selected ? `Max per purchase: ${formatMoney(selected.perTxCap)}` : undefined}>
                <Input value={amount} onChange={(e) => { setAmount(e.target.value); setVerdict({ kind: 'idle' }); }} inputMode="decimal" placeholder="8" />
              </Field>
              <Field label="Pay from policy">
                <Select
                  value={selected ? selected.id.toString() : ''}
                  onChange={(e) => {
                    setPolicyId(e.target.value);
                    setVerdict({ kind: 'idle' });
                  }}
                >
                  {policies.length === 0 && <option value="">No policies for {spender.name}</option>}
                  {policies.map((p) => (
                    <option key={p.id.toString()} value={p.id.toString()}>
                      {p.label}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>

            <div className="mt-3 flex flex-wrap gap-2">
              {['2', '5', '8', '15', '25', '60'].map((v) => (
                <button
                  key={v}
                  onClick={() => { setAmount(v); setVerdict({ kind: 'idle' }); }}
                  className={`rounded-xl border px-2.5 py-1 text-[12px] font-semibold transition ${
                    amount === v ? 'border-accent/60 bg-accent/15 text-accent-soft' : 'border-line text-mist hover:border-line-strong'
                  }`}
                >
                  ${v}
                </button>
              ))}
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2">
              <Button variant="ghost" onClick={check} disabled={!selected || verdict.kind === 'checking'}>
                <Icon name="shield" /> Check against the contract
              </Button>
              <Button onClick={pay} loading={busy} disabled={!selected || amountStroops <= 0n}>
                <Icon name="bolt" /> Pay {formatMoney(amountStroops, 'USDC')}
              </Button>
            </div>
            <p className="mt-2 text-[11px] leading-snug text-mist-dim">
              “Check” simulates the payment on Stellar testnet without submitting anything. “Pay” submits a real
              transaction — if a rule blocks it, the contract rejects it during simulation and no funds move.
            </p>
          </Card>

          <VerdictPanel verdict={verdict} merchant={merchant} selected={selected} amount={amountStroops} />

          <Card className="p-4">
            <h3 className="text-[13.5px] font-bold">Why this is different</h3>
            <p className="mt-1.5 text-[12.5px] leading-relaxed text-mist">
              A normal checkout app decides whether to charge you. Here the money sits in a vault owned by the
              contract, and <span className="text-chalk">only the contract</span> can move it. A compromised app, a
              modified frontend, or a malicious merchant cannot exceed the limits the owner signed.
            </p>
          </Card>
        </div>

        <div className="space-y-4">
          <Card className="p-4">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-[13.5px] font-bold">Paying as</h3>
              <button onClick={() => chooseSpender(spender.id === 'kid' ? 'agent' : 'kid')} className="text-[11px] text-cyan hover:underline">
                Switch
              </button>
            </div>
            <div className="rounded-2xl border border-line bg-ink-900/60 p-3">
              <div className="text-[13px] font-semibold">{spender.name}</div>
              <div className="text-[11px] text-mist-dim">{spender.role}</div>
              <div className="mt-2">
                <CopyButton value={spender.address} label={shortAddr(spender.address, 6)} />
              </div>
            </div>
            {selected && (
              <div className="mt-3">
                <InfoRow label="Policy">#{selected.id.toString()}</InfoRow>
                <InfoRow label="Vault balance">{formatMoney(selected.balance)} USDC</InfoRow>
                <InfoRow label="Period left">{formatMoney(data.statuses[selected.id.toString()]?.remainingPeriod ?? 0n)} USDC</InfoRow>
                <InfoRow label="Merchant">
                  {merchant ? (
                    <span className={selected.allowAllMerchants || selected.allowlist.includes(merchant.address) ? 'text-good' : 'text-bad'}>
                      {selected.allowAllMerchants || selected.allowlist.includes(merchant.address) ? 'allowed' : 'not on allowlist'}
                    </span>
                  ) : '—'}
                </InfoRow>
              </div>
            )}
          </Card>

          <Card className="p-4">
            <h3 className="text-[13.5px] font-bold">Quick attacks</h3>
            <p className="mb-2 text-[11.5px] text-mist-dim">
              {selected?.allowAllMerchants
                ? `This policy allows any merchant — overspending is stopped by the ${formatMoney(selected.perTxCap)} per-purchase cap (error #11).`
                : 'Each of these is rejected by the contract.'}
            </p>
            {selected ? (
              <div className="space-y-1.5">
                <AttackButton
                  label={`Over the ${formatMoney(selected.perTxCap)} per-purchase cap`}
                  onClick={() => {
                    setAmount(formatMoney(selected.perTxCap + STROOPS_PER_UNIT));
                    setVerdict({ kind: 'idle' });
                  }}
                />
                {allowlistBlockedMerchant && (
                  <AttackButton
                    label="Merchant not on allowlist"
                    onClick={() => {
                      setMerchantId(allowlistBlockedMerchant.id);
                      setAmount(formatMoney(selected.perTxCap));
                      setVerdict({ kind: 'idle' });
                    }}
                  />
                )}
                <AttackButton
                  label="Try to spend more than the vault holds"
                  onClick={() => {
                    const held = selected.balance > 0n ? selected.balance : selected.periodCap;
                    setAmount(formatMoney(held + STROOPS_PER_UNIT));
                    setVerdict({ kind: 'idle' });
                  }}
                />
              </div>
            ) : (
              <p className="rounded-xl border border-dashed border-line px-3 py-4 text-center text-[12px] text-mist-dim">
                No policy for this spender yet.
              </p>
            )}
            <button onClick={() => onNavigate('activity')} className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-xl border border-line py-2 text-[12px] text-mist hover:border-line-strong hover:text-chalk">
              See every blocked attempt <Icon name="arrow-right" className="h-3.5 w-3.5" />
            </button>
          </Card>
        </div>
      </div>
    </>
  );
}

function AttackButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="flex w-full items-center justify-between gap-2 rounded-xl border border-line/70 px-3 py-2 text-left text-[12px] text-mist transition hover:border-bad/40 hover:bg-bad/[0.06] hover:text-chalk"
    >
      {label}
      <Icon name="arrow-up-right" className="h-3.5 w-3.5 text-bad/70" />
    </button>
  );
}

function VerdictPanel({
  verdict,
  merchant,
  selected,
  amount,
}: {
  verdict: Verdict;
  merchant?: { name: string };
  selected?: Policy;
  amount: bigint;
}) {
  if (verdict.kind === 'idle') {
    return (
      <Card className="border-dashed p-4">
        <div className="flex items-center gap-2 text-[12.5px] text-mist">
          <Icon name="info" className="h-4 w-4 text-mist-dim" />
          Run a check to see what the contract says about this payment before submitting it.
        </div>
      </Card>
    );
  }
  if (verdict.kind === 'checking') {
    return (
      <Card className="p-4">
        <div className="flex items-center gap-2 text-[12.5px] text-mist">
          <span className="h-3 w-3 animate-spin rounded-full border-2 border-accent/40 border-t-accent" />
          Simulating against testnet…
        </div>
      </Card>
    );
  }
  if (verdict.kind === 'allowed') {
    return (
      <Card className="border-good/30 bg-good/[0.05] p-4">
        <div className="flex items-start gap-3">
          <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-good/30 bg-good/10 text-good">
            <Icon name="check" />
          </div>
          <div className="min-w-0">
            <div className="text-[13.5px] font-bold text-good">Allowed by the contract</div>
            <p className="mt-0.5 text-[12px] leading-relaxed text-mist">
              {formatMoney(amount, 'USDC')} to {merchant?.name ?? 'merchant'} is within{' '}
              {selected?.label ?? 'the policy'}’s rules. {formatMoney(verdict.remaining)} remains in this period.
            </p>
          </div>
        </div>
      </Card>
    );
  }
  return (
    <Card className="border-bad/30 bg-bad/[0.05] p-4">
      <div className="flex items-start gap-3">
        <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-bad/30 bg-bad/10 text-bad">
          <Icon name="alert" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[13.5px] font-bold text-bad">Blocked by the contract</span>
            {verdict.code ? <span className="chip border-bad/30 text-bad">Error #{verdict.code}</span> : null}
          </div>
          <div className="mt-0.5 text-[12.5px] font-semibold text-chalk">{verdict.name}</div>
          <p className="mt-1 text-[12px] font-medium leading-relaxed text-chalk">{verdict.message}</p>
          <p className="mt-0.5 text-[12px] leading-relaxed text-mist">{verdict.hint}</p>
        </div>
      </div>
    </Card>
  );
}
