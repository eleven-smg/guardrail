import { useMemo, useState } from 'react';

import { formatMoney, formatRelative, shortAddr } from '@guardrail/sdk';

import { PageHeader } from '../components/Layout';
import { Badge, Card, CopyButton, Icon, TxLink } from '../components/ui';
import { useChainData } from '../lib/chain';
import { config } from '../lib/config';
import { useDemoState, type ActivityItem } from '../lib/store';

type Filter = 'all' | 'success' | 'rejected' | 'spends' | 'subscriptions';

const KIND_LABEL: Record<string, string> = {
  setup: 'Setup',
  policy: 'Policy',
  fund: 'Funding',
  spend: 'Purchase',
  charge: 'Recurring charge',
  subscribe: 'Subscription',
  pause: 'Pause',
  resume: 'Resume',
  revoke: 'Revoke / cancel',
  plan: 'Plan',
  faucet: 'Faucet',
  withdraw: 'Withdrawal',
};

export function Activity() {
  const state = useDemoState();
  const data = useChainData();
  const [filter, setFilter] = useState<Filter>('all');

  const items = useMemo(() => {
    const list = state.activity;
    switch (filter) {
      case 'success':
        return list.filter((a) => a.status === 'success');
      case 'rejected':
        return list.filter((a) => a.status === 'rejected');
      case 'spends':
        return list.filter((a) => a.kind === 'spend');
      case 'subscriptions':
        return list.filter((a) => ['charge', 'subscribe', 'plan'].includes(a.kind));
      default:
        return list;
    }
  }, [state.activity, filter]);

  const rejected = state.activity.filter((a) => a.status === 'rejected');
  const confirmed = state.activity.filter((a) => a.status === 'success' && a.txHash);
  const volume = data.stats?.volume ?? 0n;

  return (
    <>
      <PageHeader
        title="Activity"
        subtitle="Every approved and rejected action from this session. Approvals carry a real Stellar testnet transaction hash; rejections carry the contract's error code."
        badge={<Badge tone="cyan">Live session</Badge>}
        actions={
          <a href={config.explorerContract(config.contractId)} target="_blank" rel="noreferrer" className="btn-ghost btn-sm">
            <Icon name="external" className="h-3.5 w-3.5" /> View contract
          </a>
        }
      />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Card className="p-4">
          <div className="label">Confirmed on-chain</div>
          <div className="mt-1 text-2xl font-bold tracking-tight text-good">{confirmed.length}</div>
          <div className="mt-0.5 text-[11.5px] text-mist-dim">transactions in this session</div>
        </Card>
        <Card className="p-4">
          <div className="label">Rejected by contract</div>
          <div className="mt-1 text-2xl font-bold tracking-tight text-bad">{rejected.length}</div>
          <div className="mt-0.5 text-[11.5px] text-mist-dim">blocked before funds moved</div>
        </Card>
        <Card className="p-4">
          <div className="label">Chain volume</div>
          <div className="mt-1 text-2xl font-bold tracking-tight text-accent-soft">{formatMoney(volume)}</div>
          <div className="mt-0.5 text-[11.5px] text-mist-dim">test USDC settled by the contract</div>
        </Card>
        <Card className="p-4">
          <div className="label">On-chain totals</div>
          <div className="mt-1 text-2xl font-bold tracking-tight">{data.stats ? Number(data.stats.policies) : 0}</div>
          <div className="mt-0.5 text-[11.5px] text-mist-dim">
            policies · {data.stats ? Number(data.stats.subscriptions) : 0} subscriptions
          </div>
        </Card>
      </div>

      <Card className="mt-4 overflow-hidden">
        <div className="flex flex-wrap gap-1.5 border-b border-line/70 p-3">
          {(
            [
              ['all', 'All'],
              ['success', 'Confirmed'],
              ['rejected', 'Rejected'],
              ['spends', 'Purchases'],
              ['subscriptions', 'Subscriptions'],
            ] as [Filter, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              onClick={() => setFilter(id)}
              className={`rounded-xl px-3 py-1.5 text-[12px] font-semibold transition ${
                filter === id ? 'bg-ink-700 text-chalk' : 'text-mist hover:bg-ink-800 hover:text-chalk'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {items.length === 0 ? (
          <div className="px-4 py-12 text-center text-[12.5px] text-mist-dim">
            Nothing here yet. Open <b className="text-mist">Checkout</b> and try a purchase — allowed or blocked, it will show up.
          </div>
        ) : (
          <ul className="divide-y divide-line/60">
            {items.map((item) => (
              <ActivityRow key={item.id} item={item} />
            ))}
          </ul>
        )}
      </Card>

      <div className="mt-4 flex items-start gap-2 rounded-2xl border border-line bg-ink-900/50 px-4 py-3 text-[11.5px] leading-relaxed text-mist-dim">
        <Icon name="info" className="mt-0.5 h-4 w-4 shrink-0" />
        <span>
          Blocked attempts are rejected during Soroban simulation, before a transaction is signed or submitted — so
          they have an error code, not a transaction hash. They are still real answers computed by the deployed
          contract from live ledger state. Session history is stored in this browser only; the chain state shown
          above is read from testnet.
        </span>
      </div>
    </>
  );
}

function ActivityRow({ item }: { item: ActivityItem }) {
  const tone =
    item.status === 'success' ? 'good' : item.status === 'rejected' ? 'bad' : 'warn';

  return (
    <li className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:gap-3">
      <div
        className={`hidden h-8 w-8 shrink-0 place-items-center rounded-xl border sm:grid ${
          tone === 'good'
            ? 'border-good/25 bg-good/10 text-good'
            : tone === 'bad'
              ? 'border-bad/25 bg-bad/10 text-bad'
              : 'border-warn/25 bg-warn/10 text-warn'
        }`}
      >
        <Icon
          name={
            tone === 'good' ? 'check' : tone === 'bad' ? 'alert' : 'clock'
          }
          className="h-4 w-4"
        />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[13px] font-semibold">{item.title}</span>
          <span className="chip py-0 text-[10px]">{KIND_LABEL[item.kind] ?? item.kind}</span>
          {item.simulatedOnly && <span className="chip py-0 text-[10px]">simulation</span>}
        </div>
        <div className="mt-0.5 text-[12px] leading-snug text-mist">
          {item.errorName && <span className="font-semibold text-bad">{item.errorName}</span>}
          {item.errorName ? ' — ' : ''}
          {item.detail}
        </div>
        {item.hint && <div className="mt-0.5 text-[11.5px] leading-snug text-mist-dim">{item.hint}</div>}
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2 sm:justify-end">
        {item.amount && <span className="text-[13px] font-bold">{item.amount}</span>}
        {item.status === 'success' && item.txHash && <TxLink hash={item.txHash} />}
        {item.status === 'rejected' && item.code ? (
          <span className="rounded-lg border border-bad/30 bg-bad/10 px-2 py-0.5 font-mono text-[11px] font-semibold text-bad">
            error #{item.code}
          </span>
        ) : null}
        {item.status === 'pending' && <Badge tone="warn">pending</Badge>}
        <span className="text-[11px] text-mist-dim">{formatRelative(Math.floor(item.at / 1000))}</span>
      </div>
    </li>
  );
}

export function truncateForTitle(addr: string) {
  return shortAddr(addr, 8);
}
