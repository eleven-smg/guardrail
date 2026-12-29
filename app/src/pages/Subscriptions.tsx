import { useMemo, useState } from 'react';

import { formatMoney, formatPeriod, formatRelative, toStroops } from '@guardrail/sdk';

import { PageHeader, SignerHint, type View } from '../components/Layout';
import {
  Badge,
  Button,
  Card,
  Field,
  Icon,
  Input,
  Modal,
  TxLink,
  EmptyState,
  useConfirm,
} from '../components/ui';
import { guardrail, notifyTxError, refreshSoon, runTx, useChainData } from '../lib/chain';
import { config } from '../lib/config';
import { useDemoState, type Actor } from '../lib/store';
import { toast } from '../components/ui';

export function Subscriptions({ onNavigate }: { onNavigate: (v: View) => void }) {
  const state = useDemoState();
  const data = useChainData();
  const confirm = useConfirm();
  const parent = state.actors.parent;
  const merchant = state.actors.merchant;
  const [busy, setBusy] = useState<string | null>(null);
  const [planOpen, setPlanOpen] = useState(false);
  const [subscribeTo, setSubscribeTo] = useState<{ planId: bigint; name: string; price: bigint } | null>(null);

  const policies = useMemo(() => data.policies.filter((p) => !p.revoked), [data.policies]);
  const subs = data.subs;

  async function act(key: string, fn: () => Promise<void>) {
    setBusy(key);
    try {
      await fn();
    } catch (err) {
      notifyTxError(err);
    } finally {
      setBusy(null);
    }
  }

  if (!parent || !merchant) return null;

  return (
    <>
      <PageHeader
        title="Subscriptions"
        subtitle="Recurring charges that can never exceed the policy the subscriber signed. The merchant charges; the contract enforces."
        badge={<Badge tone="cyan">Pull payments</Badge>}
        actions={
          <>
            <Button variant="ghost" onClick={() => setPlanOpen(true)}>
              <Icon name="plus" /> New plan
            </Button>
            <Button onClick={() => onNavigate('dashboard')}>
              <Icon name="shield" /> Policies
            </Button>
          </>
        }
      />

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-4">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h3 className="text-[13.5px] font-bold">Merchant plans</h3>
              <p className="text-[11.5px] text-mist-dim">Published by {merchant.name} on-chain.</p>
            </div>
            <Badge tone="neutral">{data.plans.length} total</Badge>
          </div>
          {data.plans.length === 0 ? (
            <p className="rounded-xl border border-dashed border-line px-3 py-6 text-center text-[12px] text-mist-dim">
              No plans yet. Publish one to let subscribers opt in.
            </p>
          ) : (
            <ul className="space-y-2">
              {data.plans.map((plan) => {
                const planSubs = data.planSubs[plan.id.toString()] ?? [];
                const activeSubs = planSubs.filter((s) => s.active && !s.paused).length;
                const planKey = plan.id.toString();
                return (
                  <li key={planKey} className="rounded-2xl border border-line bg-ink-900/50 p-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-[13px] font-semibold">{plan.name}</span>
                          <Badge tone={plan.active ? 'good' : 'neutral'}>{plan.active ? 'active' : 'paused'}</Badge>
                        </div>
                        <div className="mt-0.5 text-[11.5px] text-mist-dim">
                          {formatMoney(plan.price)} / {formatPeriod(plan.periodSeconds)} · {activeSubs} active subscriber
                          {activeSubs === 1 ? '' : 's'}
                        </div>
                      </div>
                      <div className="ml-auto flex shrink-0 flex-wrap items-center justify-end gap-1.5">
                        <Button
                          size="sm"
                          variant="ghost"
                          loading={busy === `plan-${planKey}`}
                          disabled={Boolean(busy) && busy !== `plan-${planKey}`}
                          title={plan.active ? 'Pause plan (blocks charges and new sign-ups)' : 'Activate plan'}
                          onClick={() =>
                            act(`plan-${planKey}`, async () => {
                              await runTx(
                                () =>
                                  guardrail.prepareUpdatePlan(
                                    merchant.address,
                                    plan.id,
                                    plan.price,
                                    plan.periodSeconds,
                                    !plan.active,
                                  ),
                                merchant,
                                {
                                  actorId: 'merchant',
                                  kind: 'plan',
                                  title: plan.active ? 'Plan paused' : 'Plan activated',
                                  detail: `${plan.name} · ${formatMoney(plan.price)} / ${formatPeriod(plan.periodSeconds)}`,
                                },
                              );
                              toast.success(
                                plan.active ? 'Plan paused' : 'Plan activated',
                                plan.active
                                  ? 'Charges and new subscriptions are rejected while the plan is paused.'
                                  : 'New subscribers can sign up and existing subscriptions can be charged again.',
                              );
                              await refreshSoon();
                            })
                          }
                        >
                          {busy !== `plan-${planKey}` && (
                            <Icon name={plan.active ? 'pause' : 'play'} className="h-3.5 w-3.5" />
                          )}
                          {plan.active ? 'Pause' : 'Activate'}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={!plan.active || (Boolean(busy) && busy !== `plan-${planKey}`)}
                          title={plan.active ? 'Subscribe with a policy' : 'Activate the plan before subscribing'}
                          onClick={() => setSubscribeTo({ planId: plan.id, name: plan.name, price: plan.price })}
                        >
                          Subscribe
                        </Button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <Card className="p-4">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h3 className="text-[13.5px] font-bold">Your subscriptions</h3>
              <p className="text-[11.5px] text-mist-dim">
                Signed by the subscriber or policy owner. Each charge runs through a policy.
              </p>
            </div>
            <button
              onClick={() => refreshSoon(0)}
              aria-label="Refresh subscriptions"
              title="Refresh subscriptions"
              className="text-[11.5px] text-mist hover:text-chalk"
            >
              <Icon name="refresh" className="h-3.5 w-3.5" />
            </button>
          </div>
          {subs.length === 0 ? (
            <p className="rounded-xl border border-dashed border-line px-3 py-6 text-center text-[12px] text-mist-dim">
              No subscriptions yet. Subscribe to a plan to see recurring charges enforced by the contract.
            </p>
          ) : (
            <ul className="space-y-2">
              {subs.map((sub) => {
                const plan = data.plans.find((p) => p.id === sub.planId);
                const policy = policies.find((p) => p.id === sub.policyId);
                const due = sub.nextChargeAt <= Math.floor(Date.now() / 1000);
                const key = sub.id.toString();
                return (
                  <li key={key} className="rounded-2xl border border-line bg-ink-900/50 p-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate text-[13px] font-semibold">{plan?.name ?? `Plan #${sub.planId}`}</span>
                          {sub.active && !sub.paused ? (
                            <Badge tone={due ? 'warn' : 'good'}>{due ? 'due now' : 'active'}</Badge>
                          ) : (
                            <Badge tone="neutral">{sub.paused ? 'paused' : 'cancelled'}</Badge>
                          )}
                        </div>
                        <div className="mt-0.5 text-[11.5px] text-mist-dim">
                          {formatMoney(sub.amount)} / {formatPeriod(plan?.periodSeconds ?? 2_592_000)} · next{' '}
                          {formatRelative(sub.nextChargeAt)} · charged {sub.chargeCount}×
                        </div>
                        <div className="mt-1 text-[11px] text-mist-dim">
                          via {policy?.label ?? `policy #${sub.policyId}`}
                        </div>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1.5">
                        {sub.active && !sub.paused && (
                          <Button
                            size="sm"
                            variant={due ? 'primary' : 'ghost'}
                            loading={busy === `charge-${key}`}
                            onClick={() =>
                              act(`charge-${key}`, async () => {
                                const res = await runTx(
                                  () => guardrail.prepareCharge(merchant.address, sub.id),
                                  merchant,
                                  {
                                    actorId: 'merchant',
                                    kind: 'charge',
                                    title: 'Subscription charged',
                                    detail: plan?.name ?? `Plan #${sub.planId}`,
                                    amount: formatMoney(sub.amount, 'USDC'),
                                    policyId: sub.policyId.toString(),
                                  },
                                );
                                toast.success('Charge settled', `${formatMoney(sub.amount, 'USDC')} collected by ${merchant.name}.`, res.hash);
                                await refreshSoon();
                              })
                            }
                          >
                            <Icon name="bolt" className="h-3.5 w-3.5" /> Charge now
                          </Button>
                        )}
                        <div className="flex gap-1">
                          {sub.active && (
                            <Button
                              size="sm"
                              variant="ghost"
                              loading={busy === `pause-${key}`}
                              onClick={() =>
                                act(`pause-${key}`, async () => {
                                  const tx = sub.paused
                                    ? guardrail.prepareResumeSubscription(parent.address, sub.id)
                                    : guardrail.preparePauseSubscription(parent.address, sub.id);
                                  await runTx(() => tx, parent, {
                                    actorId: 'parent',
                                    kind: sub.paused ? 'resume' : 'pause',
                                    title: sub.paused ? 'Subscription resumed' : 'Subscription paused',
                                    detail: plan?.name ?? `Plan #${sub.planId}`,
                                  });
                                  toast.success(sub.paused ? 'Subscription resumed' : 'Subscription paused');
                                  await refreshSoon();
                                })
                              }
                              title={sub.paused ? 'Resume' : 'Pause'}
                            >
                              <Icon name={sub.paused ? 'play' : 'pause'} className="h-3.5 w-3.5" />
                            </Button>
                          )}
                          {sub.active && (
                            <Button
                              size="sm"
                              variant="danger"
                              loading={busy === `cancel-${key}`}
                              onClick={() =>
                                act(`cancel-${key}`, async () => {
                                  const ok = await confirm({
                                    title: 'Cancel this subscription?',
                                    body: `${merchant.name} will not be able to charge you again for ${plan?.name ?? 'this plan'}.`,
                                    confirmLabel: 'Cancel subscription',
                                    danger: true,
                                  });
                                  if (!ok) return;
                                  await runTx(
                                    () => guardrail.prepareCancelSubscription(parent.address, sub.id),
                                    parent,
                                    { actorId: 'parent', kind: 'revoke', title: 'Subscription cancelled', detail: plan?.name ?? `Plan #${sub.planId}` },
                                  );
                                  toast.success('Subscription cancelled');
                                  await refreshSoon();
                                })
                              }
                              title="Cancel"
                            >
                              <Icon name="x" className="h-3.5 w-3.5" />
                            </Button>
                          )}
                        </div>
                      </div>
                    </div>
                    {sub.chargeCount > 0 && (
                      <div className="mt-2 flex items-center justify-between border-t border-line/60 pt-2 text-[11px] text-mist-dim">
                        <span>Total collected {formatMoney(sub.totalCharged)} USDC</span>
                        <span>last charged {formatRelative(sub.lastChargedAt)}</span>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card className="p-4">
          <h3 className="text-[13.5px] font-bold">How recurring billing stays safe</h3>
          <ol className="mt-2 space-y-2 text-[12.5px] leading-relaxed text-mist">
            <li className="flex gap-2">
              <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full border border-line text-[10px] font-bold text-mist-dim">1</span>
              The subscriber signs <b className="text-chalk">once</b> — a policy with a per-period cap and a merchant allowlist.
            </li>
            <li className="flex gap-2">
              <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full border border-line text-[10px] font-bold text-mist-dim">2</span>
              The merchant can pull a charge at most once per period, and never above the plan price.
            </li>
            <li className="flex gap-2">
              <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full border border-line text-[10px] font-bold text-mist-dim">3</span>
              If the merchant raises the price past the cap, the charge is rejected. The subscriber can cancel instantly.
            </li>
          </ol>
        </Card>

        <Card className="p-4">
          <h3 className="text-[13.5px] font-bold">Recent charges</h3>
          <div className="mt-2">
            {state.activity.filter((a) => a.kind === 'charge' || a.kind === 'subscribe').length === 0 ? (
              <p className="rounded-xl border border-dashed border-line px-3 py-6 text-center text-[12px] text-mist-dim">
                Charges and sign-ups will appear here with their transaction hashes.
              </p>
            ) : (
              <ul className="divide-y divide-line/60">
                {state.activity
                  .filter((a) => a.kind === 'charge' || a.kind === 'subscribe')
                  .slice(0, 8)
                  .map((a) => (
                    <li key={a.id} className="flex items-center justify-between gap-2 py-2">
                      <div className="min-w-0">
                        <div className="truncate text-[12.5px] font-medium">{a.title}</div>
                        <div className="truncate text-[11px] text-mist-dim">{a.detail}</div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        {a.amount && <span className="text-[12px] font-semibold">{a.amount}</span>}
                        {a.txHash ? (
                          <TxLink hash={a.txHash} />
                        ) : a.status === 'rejected' ? (
                          <Badge tone="bad">#{a.code}</Badge>
                        ) : (
                          <Badge tone="warn">pending</Badge>
                        )}
                      </div>
                    </li>
                  ))}
              </ul>
            )}
          </div>
        </Card>
      </div>

      <CreatePlanModal
        open={planOpen}
        onClose={() => setPlanOpen(false)}
        merchant={merchant}
        onDone={async () => {
          setPlanOpen(false);
          await refreshSoon(600);
        }}
      />

      <SubscribeModal
        target={subscribeTo}
        parent={parent}
        policies={policies}
        onClose={() => setSubscribeTo(null)}
        onDone={async () => {
          setSubscribeTo(null);
          await refreshSoon(600);
        }}
      />
    </>
  );
}

function CreatePlanModal({
  open,
  onClose,
  merchant,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  merchant: Actor;
  onDone: () => Promise<void>;
}) {
  const [name, setName] = useState('DemoShop Premium');
  const [price, setPrice] = useState('7');
  const [period, setPeriod] = useState<'week' | 'month' | 'year'>('month');
  const [busy, setBusy] = useState(false);

  async function submit() {
    let stroops: bigint;
    try {
      stroops = toStroops(price);
    } catch {
      toast.error('Invalid price', 'Use a number like 7 or 4.99.');
      return;
    }
    if (!name.trim() || stroops <= 0n) {
      toast.error('Missing details', 'Give the plan a name and a positive price.');
      return;
    }
    const seconds = period === 'week' ? 604_800 : period === 'year' ? 31_536_000 : 2_592_000;
    setBusy(true);
    try {
      await runTx(
        () => guardrail.prepareCreatePlan(merchant.address, config.tokenId, name.trim(), stroops, seconds),
        merchant,
        { actorId: 'merchant', kind: 'plan', title: 'Plan published', detail: `${name.trim()} · ${formatMoney(stroops)}/${period}` },
      );
      toast.success('Plan published', `${name.trim()} is live for subscribers.`);
      await onDone();
    } catch (err) {
      notifyTxError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Publish a plan" subtitle="The merchant signs this. Subscribers can opt in with a policy.">
      <div className="space-y-3">
        <Field label="Plan name">
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Price (USDC)">
            <Input value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" />
          </Field>
          <Field label="Billed">
            <select value={period} onChange={(e) => setPeriod(e.target.value as typeof period)} className="input">
              <option value="week">Weekly</option>
              <option value="month">Monthly</option>
              <option value="year">Yearly</option>
            </select>
          </Field>
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={submit} loading={busy}>Publish plan</Button>
        </div>
      </div>
    </Modal>
  );
}

function SubscribeModal({
  target,
  parent,
  policies,
  onClose,
  onDone,
}: {
  target: { planId: bigint; name: string; price: bigint } | null;
  parent: Actor;
  policies: { id: bigint; label: string; perTxCap: bigint; periodCap: bigint }[];
  onClose: () => void;
  onDone: () => Promise<void>;
}) {
  const [policyId, setPolicyId] = useState('');
  const [busy, setBusy] = useState(false);

  const eligible = policies.filter((p) => p.perTxCap >= (target?.price ?? 0n));
  const chosen = eligible.find((p) => p.id.toString() === policyId) ?? eligible[0];

  async function submit() {
    if (!target || !chosen) {
      toast.error('No eligible policy', 'Create a policy whose per-purchase cap covers this plan price.');
      return;
    }
    setBusy(true);
    try {
      await runTx(
        () => guardrail.prepareSubscribe(parent.address, target.planId, chosen.id),
        parent,
        { actorId: 'parent', kind: 'subscribe', title: 'Subscription activated', detail: target.name, policyId: chosen.id.toString() },
      );
      toast.success('Subscribed', `${target.name} will charge ${formatMoney(target.price)} from ${chosen.label}.`);
      await onDone();
    } catch (err) {
      notifyTxError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={Boolean(target)}
      onClose={onClose}
      title={target ? `Subscribe to ${target.name}` : 'Subscribe'}
      subtitle="Subscribing does not charge immediately. The merchant charges separately, and every charge must pass the policy's caps."
    >
      <div className="space-y-3">
        <div className="rounded-2xl border border-line bg-ink-900/60 px-3 py-2.5 text-[12.5px]">
          <div className="flex items-center justify-between">
            <span className="text-mist">Plan price</span>
            <span className="font-semibold">{target ? formatMoney(target.price) : '—'} USDC</span>
          </div>
        </div>
        <Field label="Pay from policy" hint={eligible.length === 0 ? 'No policy has a high enough per-purchase cap.' : undefined}>
          <select
            value={chosen ? chosen.id.toString() : ''}
            onChange={(e) => setPolicyId(e.target.value)}
            className="input"
          >
            {eligible.length === 0 && <option value="">No eligible policy</option>}
            {eligible.map((p) => (
              <option key={p.id.toString()} value={p.id.toString()}>
                {p.label} — max {formatMoney(p.perTxCap)} / {formatMoney(p.periodCap)} per period
              </option>
            ))}
          </select>
        </Field>
        <SignerHint actorId="parent" />
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={submit} loading={busy} disabled={!chosen}>Subscribe</Button>
        </div>
      </div>
    </Modal>
  );
}
