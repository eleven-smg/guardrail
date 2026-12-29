import { formatMoney, formatPeriod, formatRelative, formatTime, shortAddr, type Policy, type PolicyStatus } from '@guardrail/sdk';

import { useDemoState } from '../lib/store';
import { Avatar, Badge, Button, Icon, Progress } from './ui';

export function policyTone(p: Policy, s?: PolicyStatus): 'good' | 'warn' | 'bad' | 'neutral' {
  if (p.revoked) return 'bad';
  if (p.paused) return 'warn';
  if (s?.expired) return 'bad';
  return 'good';
}

export function PolicyCard({
  policy,
  status,
  onFund,
  onTogglePause,
  onEdit,
  onRevoke,
  onWithdraw,
  busy,
  locked,
  compact,
}: {
  policy: Policy;
  status?: PolicyStatus;
  onFund?: () => void;
  onTogglePause?: () => void;
  onEdit?: () => void;
  onRevoke?: () => void;
  onWithdraw?: () => void;
  /** Action currently running on THIS card: 'fund' | 'pause' | 'withdraw' | 'revoke'. */
  busy?: string | null;
  /** Another transaction is running elsewhere; disable buttons without showing a spinner. */
  locked?: boolean;
  compact?: boolean;
}) {
  const state = useDemoState();
  const subject = Object.values(state.actors).find((a) => a?.address === policy.subject);
  const merchantNames = policy.allowAllMerchants
    ? ['Any merchant']
    : policy.allowlist.map((addr) => state.merchants.find((m) => m.address === addr)?.name ?? shortAddr(addr, 3));
  const disabled = Boolean(busy) || Boolean(locked);

  const spent = status?.periodSpent ?? policy.periodSpent;
  const cap = policy.periodCap;
  const usedPct = cap > 0n ? Number((spent * 1000n) / cap) / 10 : 0;
  const remaining = status?.remainingPeriod ?? cap - spent;
  const tone = policyTone(policy, status);

  return (
    <div className={`card card-hover flex flex-col overflow-hidden ${policy.revoked ? 'opacity-70' : ''}`}>
      <div className="flex items-start justify-between gap-3 p-4 pb-3">
        <div className="flex min-w-0 items-start gap-2.5">
          {subject && <Avatar initials={subject.initials} accent={subject.accent} emoji={subject.emoji} />}
          <div className="min-w-0">
            <div className="truncate text-[14px] font-bold leading-tight">{policy.label || `Policy #${policy.id}`}</div>
            <div className="mt-0.5 text-[11.5px] text-mist-dim">
              for <span className="text-mist">{subject?.name ?? shortAddr(policy.subject, 4)}</span> · #{policy.id.toString()}
            </div>
          </div>
        </div>
        {policy.revoked ? (
          <Badge tone="bad">Revoked</Badge>
        ) : policy.paused ? (
          <Badge tone="warn">Paused</Badge>
        ) : status?.expired ? (
          <Badge tone="bad">Expired</Badge>
        ) : (
          <Badge tone="good">
            <span className="h-1.5 w-1.5 rounded-full bg-good" /> Active
          </Badge>
        )}
      </div>

      <div className="px-4">
        <div className="flex items-end justify-between gap-2">
          <div>
            <div className="text-[22px] font-extrabold leading-none tracking-tight">{formatMoney(remaining)}</div>
            <div className="mt-1 text-[10.5px] font-medium uppercase tracking-[0.14em] text-mist-dim">
              left this {formatPeriod(policy.periodSeconds)}
            </div>
          </div>
          <div className="text-right">
            <div className="text-[12.5px] font-semibold">{formatMoney(cap)}</div>
            <div className="text-[10.5px] text-mist-dim">period budget</div>
          </div>
        </div>
        <div className="mt-3">
          <Progress value={usedPct} tone={tone === 'bad' ? 'bad' : tone === 'warn' ? 'warn' : usedPct > 80 ? 'warn' : 'accent'} />
          <div className="mt-1.5 flex justify-between text-[10.5px] text-mist-dim">
            <span>{formatMoney(spent)} spent</span>
            <span>resets {formatRelative(status?.periodEndsAt ?? policy.periodStart + policy.periodSeconds)}</span>
          </div>
        </div>
      </div>

      {!compact && (
        <div className="mt-3.5 flex flex-wrap gap-1.5 px-4">
          <span className="chip">
            <Icon name="coin" className="h-3 w-3" /> {formatMoney(policy.perTxCap)} / purchase
          </span>
          <span className="chip">
            <Icon name="bag" className="h-3 w-3" />
            {policy.allowAllMerchants ? 'Any merchant' : merchantNames.join(', ')}
          </span>
          <span className="chip">
            <Icon name="clock" className="h-3 w-3" />
            {policy.expiresAt ? `expires ${formatTime(policy.expiresAt)}` : 'no expiry'}
          </span>
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line/60 px-4 py-2.5">
        <div className="min-w-0">
          <div className="text-[10px] uppercase tracking-[0.14em] text-mist-dim">Vault</div>
          <div className="text-[13px] font-semibold">{formatMoney(policy.balance)} USDC</div>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          {onFund && !policy.revoked && (
            <Button size="sm" variant="ghost" onClick={onFund} loading={busy === 'fund'} disabled={disabled}>
              Top up
            </Button>
          )}
          {onWithdraw && !policy.revoked && (
            <Button size="sm" variant="ghost" onClick={onWithdraw} loading={busy === 'withdraw'} disabled={disabled} title="Withdraw unspent funds">
              {busy !== 'withdraw' && <Icon name="arrow-up-right" className="h-3.5 w-3.5" />}
            </Button>
          )}
          {onTogglePause && !policy.revoked && (
            <Button size="sm" variant="ghost" onClick={onTogglePause} loading={busy === 'pause'} disabled={disabled} title={policy.paused ? 'Resume' : 'Pause'}>
              {busy !== 'pause' && <Icon name={policy.paused ? 'play' : 'pause'} className="h-3.5 w-3.5" />}
            </Button>
          )}
          {onEdit && !policy.revoked && (
            <Button size="sm" variant="ghost" onClick={onEdit} disabled={disabled} title="Edit rules">
              <Icon name="settings" className="h-3.5 w-3.5" />
            </Button>
          )}
          {onRevoke && !policy.revoked && (
            <Button size="sm" variant="danger" onClick={onRevoke} loading={busy === 'revoke'} disabled={disabled} title="Revoke and refund">
              {busy !== 'revoke' && <Icon name="trash" className="h-3.5 w-3.5" />}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
