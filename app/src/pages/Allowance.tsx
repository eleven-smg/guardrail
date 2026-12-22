import { useMemo } from 'react';

import { formatMoney, formatPeriod, formatRelative, formatTime } from '@guardrail/sdk';

import { PageHeader, type View } from '../components/Layout';
import { PolicyCard } from '../components/PolicyCard';
import { Badge, Button, Card, Icon, Ring, Stat, TxLink, EmptyState } from '../components/ui';
import { useChainData } from '../lib/chain';
import { useDemoState, type ActorId } from '../lib/store';

export function Allowance({ onNavigate }: { onNavigate: (v: View) => void }) {
  const state = useDemoState();
  const data = useChainData();
  const viewerId: ActorId = state.activeActor === 'agent' ? 'agent' : 'kid';
  const subject = state.actors[viewerId];

  const policies = useMemo(
    () => data.policies.filter((p) => subject && p.subject === subject.address && !p.revoked),
    [data.policies, subject],
  );
  const primary = policies[0];
  const status = primary ? data.statuses[primary.id.toString()] : undefined;
  const pct = status && status.periodCap > 0n ? Number((status.remainingPeriod * 1000n) / status.periodCap) / 10 : 0;
  const logs = state.activity.filter((a) => a.actorId === viewerId && a.kind === 'spend').slice(0, 8);

  if (!subject) return null;

  return (
    <>
      <PageHeader
        title={`${subject.name}'s allowance`}
        subtitle="What the contract will actually let this account spend right now — read live from testnet."
        badge={<Badge tone={viewerId === 'agent' ? 'cyan' : 'accent'}>{viewerId === 'agent' ? 'AI agent' : 'Teen'}</Badge>}
        actions={
          <Button onClick={() => onNavigate('checkout')}>
            <Icon name="bag" /> Make a purchase
          </Button>
        }
      />

      {policies.length === 0 ? (
        <EmptyState
          icon="wallet"
          title="No allowance yet"
          body="Ask the owner to create a policy for this account. Once funded, the remaining budget appears here instantly."
          action={<Button onClick={() => onNavigate('dashboard')}>Back to policies</Button>}
        />
      ) : (
        <>
          <Card className="overflow-hidden">
            <div className="grid-lines flex flex-col items-center gap-5 p-5 sm:flex-row sm:gap-8 sm:p-6">
              <Ring value={pct} label={formatMoney(status?.remainingPeriod ?? 0n)} sublabel={`left this ${formatPeriod(primary.periodSeconds)}`} size={148} />
              <div className="flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-[17px] font-bold">{primary.label}</h2>
                  {primary.paused ? <Badge tone="warn">Paused</Badge> : <Badge tone="good">Active</Badge>}
                </div>
                <p className="mt-1 text-[12.5px] text-mist">
                  {formatMoney(primary.perTxCap)} max per purchase · resets {formatRelative(status?.periodEndsAt ?? 0)}
                </p>
                <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
                  <Stat label="Vault" value={formatMoney(primary.balance)} hint="funded by owner" />
                  <Stat label="Per purchase" value={formatMoney(primary.perTxCap)} />
                  <Stat label="Spent" value={formatMoney(status?.periodSpent ?? 0n)} hint={`of ${formatMoney(primary.periodCap)}`} />
                </div>
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <span className="chip">
                    <Icon name="bag" className="h-3 w-3" />
                    {primary.allowAllMerchants
                      ? 'Any merchant'
                      : primary.allowlist
                          .map((a) => state.merchants.find((m) => m.address === a)?.name ?? 'Merchant')
                          .join(' · ')}
                  </span>
                  <span className="chip">
                    <Icon name="clock" className="h-3 w-3" />
                    {primary.expiresAt ? `expires ${formatTime(primary.expiresAt)}` : 'no expiry'}
                  </span>
                  {primary.expiresAt > 0 && (
                    <span className="chip">
                      <Icon name="shield" className="h-3 w-3" /> auto-stops
                    </span>
                  )}
                </div>
              </div>
            </div>
          </Card>

          {policies.length > 1 && (
            <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {policies.slice(1).map((p) => (
                <PolicyCard key={p.id.toString()} policy={p} status={data.statuses[p.id.toString()]} compact />
              ))}
            </div>
          )}

          <div className="mt-6 grid gap-3 lg:grid-cols-2">
            <Card className="p-4">
              <div className="mb-2 flex items-center justify-between">
                <h3 className="text-[13.5px] font-bold">Recent purchases</h3>
                <button onClick={() => onNavigate('activity')} className="text-[11.5px] text-cyan hover:underline">View all</button>
              </div>
              {logs.length === 0 ? (
                <p className="rounded-xl border border-dashed border-line px-3 py-6 text-center text-[12px] text-mist-dim">
                  No purchases yet. Try one in Checkout — allowed and blocked attempts both show up here.
                </p>
              ) : (
                <ul className="divide-y divide-line/60">
                  {logs.map((l) => (
                    <li key={l.id} className="flex items-center justify-between gap-2 py-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className={`h-1.5 w-1.5 rounded-full ${l.status === 'success' ? 'bg-good' : l.status === 'rejected' ? 'bg-bad' : 'bg-warn'}`} />
                          <span className="truncate text-[12.5px] font-medium">{l.detail}</span>
                        </div>
                        <div className="truncate text-[10.5px] text-mist-dim">
                          {formatRelative(Math.floor(l.at / 1000))} {l.errorName ? `· ${l.errorName} #${l.code}` : ''}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        {l.amount && <span className="text-[12px] font-semibold">{l.amount}</span>}
                        {l.txHash && <TxLink hash={l.txHash} />}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card className="p-4">
              <h3 className="text-[13.5px] font-bold">What you can do</h3>
              <ul className="mt-2 space-y-2.5 text-[12.5px] leading-relaxed text-mist">
                <li className="flex gap-2">
                  <Icon name="check" className="mt-0.5 h-4 w-4 shrink-0 text-good" />
                  Spend up to <b className="text-chalk">{formatMoney(status?.remainingTx ?? 0n)}</b> on your next purchase.
                </li>
                <li className="flex gap-2">
                  <Icon name="check" className="mt-0.5 h-4 w-4 shrink-0 text-good" />
                  Only at <b className="text-chalk">{primary.allowAllMerchants ? 'any merchant' : primary.allowlist.map((a) => state.merchants.find((m) => m.address === a)?.name ?? 'approved merchant').join(', ')}</b>.
                </li>
                <li className="flex gap-2">
                  <Icon name="clock" className="mt-0.5 h-4 w-4 shrink-0 text-cyan" />
                  Your budget resets {formatRelative(status?.periodEndsAt ?? 0)} — no action needed.
                </li>
                <li className="flex gap-2">
                  <Icon name="lock" className="mt-0.5 h-4 w-4 shrink-0 text-mist-dim" />
                  You cannot raise your own limits: only the owner can, and only with their signature.
                </li>
              </ul>
            </Card>
          </div>
        </>
      )}
    </>
  );
}
