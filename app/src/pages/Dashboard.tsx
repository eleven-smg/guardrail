import { useMemo, useState } from 'react';

import { PERIOD, formatMoney, formatRelative, toStroops, type Policy } from '@guardrail/sdk';

import { PolicyCard } from '../components/PolicyCard';
import { PageHeader } from '../components/Layout';
import type { View } from '../components/Layout';
import {
  Badge,
  Button,
  Card,
  Field,
  Icon,
  Input,
  Modal,
  Select,
  Stat,
  TxLink,
  EmptyState,
  useConfirm,
} from '../components/ui';
import { guardrail, notifyTxError, refresh, refreshSoon, runTx, token, useChainData } from '../lib/chain';
import { config } from '../lib/config';
import { store, useDemoState, type Actor, type ActorId } from '../lib/store';
import { toast } from '../components/ui';

export function Dashboard({ onNavigate }: { onNavigate: (v: View) => void }) {
  const state = useDemoState();
  const data = useChainData();
  const confirm = useConfirm();
  const parent = state.actors.parent;
  const active = state.actors[state.activeActor];
  const [busy, setBusy] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Policy | null>(null);
  const [funding, setFunding] = useState<Policy | null>(null);

  const owned = useMemo(
    () => data.policies.filter((p) => parent && p.owner === parent.address),
    [data.policies, parent],
  );
  const totalProtected = owned.reduce((sum, p) => sum + p.balance, 0n);
  const activePolicies = owned.filter((p) => !p.paused && !p.revoked).length;
  const weeklyLeft = owned
    .filter((p) => !p.revoked)
    .reduce((sum, p) => sum + (data.statuses[p.id.toString()]?.remainingPeriod ?? 0n), 0n);
  const blocked = state.activity.filter((a) => a.status === 'rejected').slice(0, 4);
  const successes = state.activity.filter((a) => a.status === 'success' && a.txHash);

  async function act(key: string, fn: () => Promise<void>) {
    setBusy(key);
    try {
      await fn();
    } catch (err) {
      notifyTxError(err);
    } finally {
      setBusy((cur) => (cur === key ? null : cur));
    }
  }

  async function claimFaucet() {
    if (!active) return;
    await act('faucet', async () => {
      await runTx(() => token.prepareFaucet(active.address), active, {
        actorId: active.id,
        kind: 'faucet',
        title: 'Test USDC claimed',
        detail: `${active.name} · TUSD faucet`,
        amount: formatMoney(config.faucetAmount, 'USDC'),
      });
      toast.success(
        'Test USDC claimed',
        `${formatMoney(config.faucetAmount, 'USDC')} minted to ${active.name}'s wallet.`,
      );
      await refreshSoon(600);
    });
  }

  if (!parent) return null;

  return (
    <>
      <PageHeader
        title="Policies"
        subtitle="Every rule below is enforced by the Guardrail contract on Stellar testnet — not by this app."
        actions={
          <>
            <Button
              variant="ghost"
              onClick={claimFaucet}
              loading={busy === 'faucet'}
              disabled={!active || Boolean(busy)}
              title={active ? `Mint test USDC to ${active.name}'s wallet` : undefined}
            >
              <Icon name="coin" /> Get test USDC
            </Button>
            <Button variant="ghost" onClick={() => onNavigate('activity')}>
              <Icon name="receipt" /> Activity
            </Button>
            <Button onClick={() => { setEditing(null); setFormOpen(true); }}>
              <Icon name="plus" /> New policy
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Card className="p-4">
          <Stat label="Protected" value={formatMoney(totalProtected, 'USDC')} hint="held in policy vaults" tone="accent" />
        </Card>
        <Card className="p-4">
          <Stat label="Active policies" value={`${activePolicies}`} hint={`${owned.length} total`} />
        </Card>
        <Card className="p-4">
          <Stat label="Budget left" value={formatMoney(weeklyLeft)} hint="across all periods" tone="good" />
        </Card>
        <Card className="p-4">
          <Stat
            label="Blocked attempts"
            value={`${state.activity.filter((a) => a.status === 'rejected').length}`}
            hint="rejected on-chain"
            tone={blocked.length ? 'bad' : undefined}
          />
        </Card>
      </div>

      <div className="mt-6 flex items-center justify-between">
        <h2 className="text-[15px] font-bold">Policy cards</h2>
        <button onClick={() => refresh()} className="flex items-center gap-1.5 text-[12px] text-mist hover:text-chalk">
          <Icon name="refresh" className="h-3.5 w-3.5" /> {data.loading ? 'Refreshing…' : 'Refresh chain state'}
        </button>
      </div>

      {owned.length === 0 ? (
        <div className="mt-3">
          <EmptyState
            icon="shield"
            title="No policies yet"
            body="Create a policy to give a teen, teammate or AI agent a real on-chain allowance with caps and an allowlist."
            action={<Button onClick={() => setFormOpen(true)}><Icon name="plus" /> Create your first policy</Button>}
          />
        </div>
      ) : (
        <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {owned.map((p) => {
            const status = data.statuses[p.id.toString()];
            const idStr = p.id.toString();
            const cardBusy = busy && busy.endsWith(`-${idStr}`) ? busy.slice(0, -(idStr.length + 1)) : null;
            return (
              <PolicyCard
                key={idStr}
                policy={p}
                status={status}
                busy={cardBusy}
                locked={Boolean(busy)}
                onFund={() => setFunding(p)}
                onTogglePause={() =>
                  act(`pause-${idStr}`, async () => {
                    const tx = p.paused
                      ? guardrail.prepareResume(p.id, parent.address)
                      : guardrail.preparePause(p.id, parent.address);
                    await runTx(() => tx, parent, {
                      actorId: 'parent',
                      kind: p.paused ? 'resume' : 'pause',
                      title: p.paused ? 'Policy resumed' : 'Policy paused',
                      detail: p.label,
                      policyId: idStr,
                    });
                    toast.success(p.paused ? 'Policy resumed' : 'Policy paused', p.paused ? 'Spending is allowed again.' : 'Every spend will be rejected until you resume.');
                    await refreshSoon();
                  })
                }
                onEdit={() => { setEditing(p); setFormOpen(true); }}
                onWithdraw={() =>
                  act(`withdraw-${idStr}`, async () => {
                    if (p.balance === 0n) {
                      toast.info('Nothing to withdraw', 'The vault is empty.');
                      return;
                    }
                    const ok = await confirm({
                      title: 'Withdraw remaining funds?',
                      body: `${formatMoney(p.balance, 'USDC')} returns to ${parent.name}. The policy stays active with an empty vault.`,
                      confirmLabel: 'Withdraw all',
                    });
                    if (!ok) return;
                    await runTx(
                      () => guardrail.prepareWithdraw(p.id, parent.address, p.balance),
                      parent,
                      { actorId: 'parent', kind: 'withdraw', title: 'Vault withdrawn', detail: p.label, policyId: idStr, amount: formatMoney(p.balance, 'USDC') },
                    );
                    toast.success('Funds withdrawn', `${formatMoney(p.balance, 'USDC')} returned to ${parent.name}.`);
                    await refreshSoon();
                  })
                }
                onRevoke={() =>
                  act(`revoke-${idStr}`, async () => {
                    const ok = await confirm({
                      title: 'Revoke this policy?',
                      body: `This is permanent. ${formatMoney(p.balance, 'USDC')} left in the vault is refunded to ${parent.name}, and every future spend is rejected.`,
                      confirmLabel: 'Revoke policy',
                      danger: true,
                    });
                    if (!ok) return;
                    await runTx(() => guardrail.prepareRevoke(p.id, parent.address), parent, {
                      actorId: 'parent',
                      kind: 'revoke',
                      title: 'Policy revoked',
                      detail: p.label,
                      policyId: idStr,
                    });
                    toast.success('Policy revoked', 'Vault refunded. This policy can never spend again.');
                    await refreshSoon();
                  })
                }
              />
            );
          })}
        </div>
      )}

      <div className="mt-7 grid gap-3 lg:grid-cols-2">
        <Card className="p-4">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h3 className="text-[13.5px] font-bold">Blocked attempts</h3>
              <p className="text-[11.5px] text-mist-dim">Real rejections from the contract, with error codes.</p>
            </div>
            <Badge tone={blocked.length ? 'bad' : 'neutral'}>{blocked.length ? `${blocked.length} shown` : 'none yet'}</Badge>
          </div>
          {blocked.length === 0 ? (
            <p className="rounded-xl border border-dashed border-line px-3 py-6 text-center text-[12px] text-mist-dim">
              Try an over-limit purchase in <button className="text-cyan underline" onClick={() => onNavigate('checkout')}>Checkout</button> to see the contract reject it.
            </p>
          ) : (
            <ul className="space-y-2">
              {blocked.map((b) => (
                <li key={b.id} className="flex items-start gap-2.5 rounded-xl border border-bad/15 bg-bad/[0.05] px-3 py-2">
                  <Icon name="alert" className="mt-0.5 h-4 w-4 shrink-0 text-bad" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-[12.5px] font-semibold">{b.errorName ?? b.title}</span>
                      {b.code ? <span className="chip border-bad/25 py-0 text-[10px] text-bad">#{b.code}</span> : null}
                    </div>
                    <div className="truncate text-[11.5px] text-mist">{b.detail}</div>
                  </div>
                  <span className="shrink-0 text-[10.5px] text-mist-dim">{formatRelative(Math.floor(b.at / 1000))}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="p-4">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h3 className="text-[13.5px] font-bold">On-chain proof</h3>
              <p className="text-[11.5px] text-mist-dim">Recent confirmed transactions from this session.</p>
            </div>
            <a href={config.explorerContract(config.contractId)} target="_blank" rel="noreferrer" className="chip hover:border-line-strong">
              Contract ↗
            </a>
          </div>
          {successes.length === 0 ? (
            <p className="rounded-xl border border-dashed border-line px-3 py-6 text-center text-[12px] text-mist-dim">
              No transactions yet.
            </p>
          ) : (
            <ul className="divide-y divide-line/60">
              {successes.slice(0, 6).map((s) => (
                <li key={s.id} className="flex items-center justify-between gap-3 py-2">
                  <div className="min-w-0">
                    <div className="truncate text-[12.5px] font-medium">{s.title}</div>
                    <div className="truncate text-[11px] text-mist-dim">{s.detail}</div>
                  </div>
                  {s.txHash && <TxLink hash={s.txHash} />}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <PolicyFormModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        editing={editing}
        parent={parent}
        onSaved={async () => {
          setFormOpen(false);
          await refreshSoon(600);
        }}
      />

      <FundModal
        policy={funding}
        parent={parent}
        onClose={() => setFunding(null)}
        onBusyChange={(isBusy) => {
          const fundKey = funding ? `fund-${funding.id.toString()}` : null;
          setBusy((cur) => {
            if (isBusy) return fundKey;
            return cur && cur.startsWith('fund-') ? null : cur;
          });
        }}
        onDone={async () => {
          setFunding(null);
          await refreshSoon(600);
        }}
      />
    </>
  );
}

// -------------------------------------------------------------------- funding

function FundModal({
  policy,
  parent,
  onClose,
  onBusyChange,
  onDone,
}: {
  policy: Policy | null;
  parent: Actor;
  onClose: () => void;
  onBusyChange?: (busy: boolean) => void;
  onDone: () => Promise<void>;
}) {
  const data = useChainData();
  const [amount, setAmount] = useState('25');
  const [busy, setBusy] = useState(false);
  const balance = data.balances[parent.id] ?? 0n;

  async function submit() {
    if (!policy) return;
    let stroops: bigint;
    try {
      stroops = toStroops(amount);
    } catch {
      toast.error('Invalid amount', 'Use a number like 25 or 12.50.');
      return;
    }
    if (stroops <= 0n) {
      toast.error('Invalid amount', 'Amount must be greater than zero.');
      return;
    }
    if (stroops > balance) {
      toast.error('Not enough test USDC', `You have ${formatMoney(balance, 'USDC')} in the parent wallet.`);
      return;
    }
    setBusy(true);
    onBusyChange?.(true);
    try {
      await runTx(() => guardrail.prepareFund(policy.id, parent.address, stroops), parent, {
        actorId: 'parent',
        kind: 'fund',
        title: 'Vault topped up',
        detail: policy.label,
        amount: formatMoney(stroops, 'USDC'),
        policyId: policy.id.toString(),
      });
      toast.success('Vault topped up', `${formatMoney(stroops, 'USDC')} moved into the policy vault.`);
      await onDone();
    } catch (err) {
      notifyTxError(err);
    } finally {
      setBusy(false);
      onBusyChange?.(false);
    }
  }

  return (
    <Modal
      open={Boolean(policy)}
      onClose={onClose}
      title="Top up policy vault"
      subtitle={policy ? `${policy.label} · vault holds ${formatMoney(policy.balance, 'USDC')}` : ''}
    >
      <div className="space-y-3">
        <div className="flex flex-wrap gap-2">
          {['10', '25', '50', '100'].map((v) => (
            <button
              key={v}
              onClick={() => setAmount(v)}
              className={`rounded-xl border px-3 py-1.5 text-[12.5px] font-semibold transition ${
                amount === v ? 'border-accent/60 bg-accent/15 text-accent-soft' : 'border-line text-mist hover:border-line-strong'
              }`}
            >
              ${v}
            </button>
          ))}
        </div>
        <Field label="Amount (test USDC)" hint={`Parent wallet: ${formatMoney(balance, 'USDC')}`}>
          <Input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" placeholder="25" />
        </Field>
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={submit} loading={busy}>Fund vault</Button>
        </div>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------- policy form

interface FormState {
  label: string;
  subjectId: ActorId;
  perTx: string;
  periodCap: string;
  period: string;
  allowAll: boolean;
  allowlist: string[];
  expiryDays: string;
  funding: string;
}

function PolicyFormModal({
  open,
  onClose,
  editing,
  parent,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  editing: Policy | null;
  parent: Actor;
  onSaved: () => Promise<void>;
}) {
  const state = useDemoState();
  const [busy, setBusy] = useState(false);
  const subjects = (['kid', 'agent'] as ActorId[]).map((id) => state.actors[id]).filter(Boolean) as Actor[];
  const [form, setForm] = useState<FormState>({
    label: '',
    subjectId: 'kid',
    perTx: '10',
    periodCap: '20',
    period: 'week',
    allowAll: false,
    allowlist: [],
    expiryDays: '90',
    funding: '40',
  });

  // Re-seed the form whenever the modal opens for a different policy.
  const key = editing ? editing.id.toString() : `new-${open}`;
  const [lastKey, setLastKey] = useState('');
  if (open && key !== lastKey) {
    setLastKey(key);
    if (editing) {
      const subjectId = (Object.values(state.actors).find((a) => a?.address === editing.subject)?.id ?? 'kid') as ActorId;
      setForm({
        label: editing.label,
        subjectId,
        perTx: formatMoney(editing.perTxCap),
        periodCap: formatMoney(editing.periodCap),
        period: periodKey(editing.periodSeconds),
        allowAll: editing.allowAllMerchants,
        allowlist: editing.allowlist,
        expiryDays: editing.expiresAt ? String(Math.max(1, Math.round((editing.expiresAt - Date.now() / 1000) / 86_400))) : '0',
        funding: '0',
      });
    } else {
      setForm({ label: '', subjectId: 'kid', perTx: '10', periodCap: '20', period: 'week', allowAll: false, allowlist: state.merchants.filter((m) => m.id === 'demo').map((m) => m.address), expiryDays: '90', funding: '40' });
    }
  }

  const update = (patch: Partial<FormState>) => setForm((f) => ({ ...f, ...patch }));

  async function submit() {
    const subject = state.actors[form.subjectId];
    if (!subject) return;
    let perTx: bigint, periodCap: bigint, funding: bigint;
    try {
      perTx = toStroops(form.perTx);
      periodCap = toStroops(form.periodCap);
      funding = toStroops(form.funding || '0');
    } catch {
      toast.error('Invalid amount', 'Use numbers like 10 or 12.50.');
      return;
    }
    if (perTx <= 0n || periodCap <= 0n) {
      toast.error('Invalid caps', 'Caps must be greater than zero.');
      return;
    }
    if (perTx > periodCap) {
      toast.error('Invalid caps', 'The per-purchase cap cannot exceed the period budget.');
      return;
    }
    if (!form.allowAll && form.allowlist.length === 0) {
      toast.error('Pick a merchant', 'Add at least one merchant, or allow any merchant.');
      return;
    }
    if (!form.label.trim()) {
      toast.error('Name your policy', 'A short label like “Maya — weekly allowance”.');
      return;
    }

    const periodSeconds = PERIOD[form.period.toUpperCase() as keyof typeof PERIOD] ?? PERIOD.WEEK;
    const expiryDays = Number(form.expiryDays || 0);
    const expiresAt = expiryDays > 0 ? Math.floor(Date.now() / 1000) + expiryDays * 86_400 : 0;

    setBusy(true);
    try {
      if (editing) {
        await runTx(
          () =>
            guardrail.prepareUpdatePolicy(
              {
                owner: parent.address,
                policyId: editing.id,
                label: form.label.trim(),
                perTxCap: perTx,
                periodCap,
                periodSeconds,
                allowAllMerchants: form.allowAll,
                allowlist: form.allowlist,
                expiresAt,
              },
              parent.address,
            ),
          parent,
          { actorId: 'parent', kind: 'policy', title: 'Policy updated', detail: form.label.trim(), policyId: editing.id.toString() },
        );
        toast.success('Policy updated', 'New rules are live on-chain.');
      } else {
        const res = await runTx(
          () =>
            guardrail.prepareCreatePolicy(
              {
                owner: parent.address,
                subject: subject.address,
                token: config.tokenId,
                label: form.label.trim(),
                perTxCap: perTx,
                periodCap,
                periodSeconds,
                allowAllMerchants: form.allowAll,
                allowlist: form.allowlist,
                expiresAt,
              },
              parent.address,
            ),
          parent,
          { actorId: 'parent', kind: 'policy', title: 'Policy created', detail: form.label.trim() },
        );
        const newId = BigInt(res.value as bigint | number | string);
        store.set({ policyIds: [...state.policyIds, newId.toString()] });
        toast.success('Policy created', `Policy #${newId.toString()} is live.`);
        if (funding > 0n) {
          await runTx(() => guardrail.prepareFund(newId, parent.address, funding), parent, {
            actorId: 'parent',
            kind: 'fund',
            title: 'Vault funded',
            detail: form.label.trim(),
            amount: formatMoney(funding, 'USDC'),
            policyId: newId.toString(),
          });
        }
      }
      await onSaved();
    } catch (err) {
      notifyTxError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      wide
      title={editing ? 'Edit policy' : 'New spending policy'}
      subtitle={editing ? 'Changing rules affects the next payment immediately.' : 'Caps, allowlist and expiry are enforced by the contract — the app cannot bypass them.'}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Field label="Policy name">
            <Input value={form.label} onChange={(e) => update({ label: e.target.value })} placeholder="Maya — weekly allowance" maxLength={48} />
          </Field>
        </div>
        <Field label="Spender" hint={editing ? 'Spender cannot be changed after creation.' : undefined}>
          <Select
            value={form.subjectId}
            onChange={(e) => update({ subjectId: e.target.value as ActorId })}
            disabled={Boolean(editing)}
            aria-disabled={Boolean(editing)}
            title={editing ? 'Spender cannot be changed after creation' : undefined}
          >
            {subjects.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} — {s.role}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Resets">
          <Select value={form.period} onChange={(e) => update({ period: e.target.value })}>
            <option value="day">Every day</option>
            <option value="week">Every week</option>
            <option value="month">Every month</option>
            <option value="year">Every year</option>
          </Select>
        </Field>
        <Field label="Max per purchase (USDC)">
          <Input value={form.perTx} onChange={(e) => update({ perTx: e.target.value })} inputMode="decimal" />
        </Field>
        <Field label="Budget per period (USDC)">
          <Input value={form.periodCap} onChange={(e) => update({ periodCap: e.target.value })} inputMode="decimal" />
        </Field>
        <Field label="Expires in (days, 0 = never)">
          <Input value={form.expiryDays} onChange={(e) => update({ expiryDays: e.target.value })} inputMode="numeric" />
        </Field>
        {!editing && (
          <Field label="Initial funding (USDC)">
            <Input value={form.funding} onChange={(e) => update({ funding: e.target.value })} inputMode="decimal" />
          </Field>
        )}
      </div>

      <div className="mt-4">
        <div className="label mb-2">Where can it be spent?</div>
        <label className="mb-2 flex cursor-pointer items-center gap-2.5 rounded-2xl border border-line bg-ink-900 px-3 py-2.5">
          <input type="checkbox" checked={form.allowAll} onChange={(e) => update({ allowAll: e.target.checked })} className="h-4 w-4 accent-[#8b5cf6]" />
          <span className="text-[13px] font-medium">Any merchant</span>
          <span className="ml-auto text-[11px] text-mist-dim">no allowlist</span>
        </label>
        <div className={`grid grid-cols-2 gap-2 transition ${form.allowAll ? 'pointer-events-none opacity-40' : ''}`}>
          {state.merchants.map((m) => {
            const on = form.allowlist.includes(m.address);
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => update({ allowlist: on ? form.allowlist.filter((a) => a !== m.address) : [...form.allowlist, m.address] })}
                className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-left transition ${
                  on ? 'border-accent/50 bg-accent/10' : 'border-line hover:border-line-strong'
                }`}
              >
                <span className="text-base">{m.emoji}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12.5px] font-medium">{m.name}</span>
                  <span className="block truncate text-[10.5px] text-mist-dim">{m.note}</span>
                </span>
                {on && <Icon name="check" className="h-3.5 w-3.5 text-accent-soft" />}
              </button>
            );
          })}
        </div>
      </div>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
        <p className="text-[11px] leading-snug text-mist-dim">
          {editing ? 'Rules apply to the next payment. The spender is fixed at creation.' : 'Funds move from your wallet into the policy vault.'}
        </p>
        <div className="ml-auto flex gap-2">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={submit} loading={busy}>{editing ? 'Save rules' : 'Create policy'}</Button>
        </div>
      </div>
    </Modal>
  );
}

function periodKey(seconds: number): string {
  if (seconds % PERIOD.YEAR === 0) return 'year';
  if (seconds % PERIOD.MONTH === 0) return 'month';
  if (seconds % PERIOD.WEEK === 0) return 'week';
  return 'day';
}
