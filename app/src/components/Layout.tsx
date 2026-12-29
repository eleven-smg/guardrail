import { useEffect, useRef, useState, type ReactNode } from 'react';

import { shortAddr } from '@guardrail/sdk';

import { config } from '../lib/config';
import { activeActor, store, useDemoState, type ActorId } from '../lib/store';
import { Avatar, Badge, CopyButton, Icon, type IconName } from './ui';

export type View = 'dashboard' | 'allowance' | 'checkout' | 'subscriptions' | 'activity' | 'about';

const NAV: { id: View; label: string; short?: string; icon: IconName; actorHint?: ActorId }[] = [
  { id: 'dashboard', label: 'Policies', icon: 'home' },
  { id: 'allowance', label: 'Allowance', icon: 'wallet', actorHint: 'kid' },
  { id: 'checkout', label: 'Checkout', icon: 'bag', actorHint: 'merchant' },
  { id: 'subscriptions', label: 'Subscriptions', short: 'Subs', icon: 'repeat' },
  { id: 'activity', label: 'Activity', icon: 'activity' },
];

/** Mobile bottom nav includes About so every view stays reachable without the sidebar. */
const MOBILE_NAV: { id: View; label: string; short?: string; icon: IconName }[] = [
  ...NAV,
  { id: 'about', label: 'About', icon: 'info' },
];

export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <div className="relative grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-accent to-cyan shadow-lg shadow-accent/30">
        <svg viewBox="0 0 24 24" className="h-5 w-5 text-white" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 3l7 3v6c0 4.4-3 7.4-7 9-4-1.6-7-4.6-7-9V6l7-3z" />
          <path d="M8.5 12.2l2.4 2.4 4.6-4.8" />
        </svg>
      </div>
      {!compact && (
        <div className="leading-none">
          <div className="text-[15px] font-extrabold tracking-tight">Guardrail</div>
          <div className="mt-1 hidden text-[10px] font-medium uppercase tracking-[0.18em] text-mist-dim sm:block">Spend rules on-chain</div>
        </div>
      )}
    </div>
  );
}

export function IdentitySwitcher({ align = 'left' }: { align?: 'left' | 'right' }) {
  const state = useDemoState();
  const current = activeActor(state);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, []);

  if (!current) return null;
  const actors = Object.values(state.actors).filter(Boolean);

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-2.5 rounded-2xl border border-line bg-ink-800/70 px-2.5 py-2 text-left transition hover:border-line-strong hover:bg-ink-700/60"
      >
        <Avatar initials={current.initials} accent={current.accent} emoji={current.emoji} size="sm" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-semibold leading-tight">{current.name}</div>
          <div className="truncate text-[10.5px] text-mist-dim">{current.role}</div>
        </div>
        <Icon name="chevron-down" className={`h-3.5 w-3.5 text-mist transition ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className={`pop absolute z-50 mt-2 w-full min-w-[260px] overflow-hidden rounded-2xl border border-line bg-ink-850/98 p-1.5 shadow-2xl backdrop-blur-xl ${align === 'right' ? 'right-0' : 'left-0'}`}>
          <div className="px-2 py-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-mist-dim">Sign as</div>
          {actors.map((a) => (
            <button
              key={a!.id}
              onClick={() => {
                store.setActive(a!.id);
                setOpen(false);
              }}
              className={`flex w-full items-center gap-2.5 rounded-xl px-2 py-2 text-left transition hover:bg-ink-700/70 ${a!.id === current.id ? 'bg-ink-700/50' : ''}`}
            >
              <Avatar initials={a!.initials} accent={a!.accent} emoji={a!.emoji} size="sm" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13px] font-semibold leading-tight">{a!.name}</div>
                <div className="truncate font-mono text-[10.5px] text-mist-dim">{shortAddr(a!.address, 4)}</div>
              </div>
              {a!.id === current.id && <Icon name="check" className="h-4 w-4 text-good" />}
            </button>
          ))}
          <div className="mt-1 border-t border-line px-2 pt-2 pb-1">
            <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-mist-dim">This address</div>
            <CopyButton value={current.address} label={shortAddr(current.address, 6)} />
          </div>
        </div>
      )}
    </div>
  );
}

export function Layout({ view, onNavigate, children }: { view: View; onNavigate: (v: View) => void; children: ReactNode }) {
  const state = useDemoState();
  const current = activeActor(state);

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-[1400px] overflow-x-clip">
      {/* desktop sidebar */}
      <aside className="sticky top-0 hidden h-dvh w-[248px] shrink-0 flex-col border-r border-line/70 px-4 py-5 lg:flex">
        <button onClick={() => onNavigate('dashboard')} className="text-left">
          <Logo />
        </button>

        <nav className="mt-7 flex flex-col gap-1">
          {NAV.map((item) => (
            <button
              key={item.id}
              onClick={() => onNavigate(item.id)}
              className={`group flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-[13.5px] font-medium transition ${
                view === item.id ? 'bg-ink-700/80 text-chalk shadow-inner' : 'text-mist hover:bg-ink-800/70 hover:text-chalk'
              }`}
            >
              <Icon name={item.icon} className={`h-4 w-4 ${view === item.id ? 'text-accent-soft' : 'text-mist-dim group-hover:text-mist'}`} />
              {item.label}
              {view === item.id && <span className="ml-auto h-1.5 w-1.5 rounded-full bg-accent" />}
            </button>
          ))}
        </nav>

        <div className="mt-6 rounded-2xl border border-line bg-ink-900/60 p-3">
          <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-mist-dim">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-good" /> Testnet live
          </div>
          <div className="mt-2 space-y-1.5">
            <a href={config.explorerContract(config.contractId)} target="_blank" rel="noreferrer" className="flex items-center justify-between gap-2 text-[11.5px] text-mist hover:text-chalk">
              <span>Contract</span>
              <span className="font-mono text-[10.5px] text-cyan">{shortAddr(config.contractId, 4)} ↗</span>
            </a>
            <div className="flex items-center justify-between gap-2 text-[11.5px] text-mist">
              <span>Token</span>
              <span className="font-mono text-[10.5px] text-mist-dim">TUSD</span>
            </div>
          </div>
        </div>

        <div className="mt-auto pt-4">
          <div className="mb-2 label">Active signer</div>
          <IdentitySwitcher />
          <button onClick={() => onNavigate('about')} className="mt-2 flex w-full items-center gap-2 rounded-xl px-3 py-2 text-[12.5px] text-mist-dim transition hover:bg-ink-800/70 hover:text-mist">
            <Icon name="info" className="h-4 w-4" /> About & contracts
          </button>
        </div>
      </aside>

      {/* main */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* mobile top bar */}
        <header className="sticky top-0 z-40 flex items-center justify-between gap-2 border-b border-line/70 bg-ink-950/85 px-4 py-3 backdrop-blur-xl lg:hidden">
          <Logo />
          <div className="min-w-0 max-w-[190px] flex-1">
            <IdentitySwitcher align="right" />
          </div>
        </header>

        <main className="min-w-0 flex-1 px-4 pb-28 pt-5 sm:px-6 lg:px-8 lg:pb-10 lg:pt-7">{children}</main>

        {/* mobile bottom nav */}
        <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-line/70 bg-ink-950/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl lg:hidden">
          <div className="flex items-stretch justify-around">
            {MOBILE_NAV.map((item) => (
              <button
                key={item.id}
                onClick={() => onNavigate(item.id)}
                aria-current={view === item.id ? 'page' : undefined}
                className={`flex min-w-0 flex-1 flex-col items-center gap-1 px-1 py-2.5 text-[10px] font-medium transition ${
                  view === item.id ? 'text-accent-soft' : 'text-mist-dim'
                }`}
              >
                <Icon name={item.icon} className="h-[18px] w-[18px] shrink-0" />
                <span className="w-full truncate text-center">{item.short ?? item.label}</span>
              </button>
            ))}
          </div>
        </nav>
      </div>
    </div>
  );
}

export function PageHeader({
  title,
  subtitle,
  actions,
  badge,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  badge?: ReactNode;
}) {
  return (
    <div className="mb-5 flex flex-col gap-3 sm:mb-6 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <div className="flex items-center gap-2">
          <h1 className="text-[22px] font-extrabold tracking-tight sm:text-[26px]">{title}</h1>
          {badge}
        </div>
        {subtitle && <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-mist">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function ActorPill({ id, note }: { id: ActorId; note?: string }) {
  const state = useDemoState();
  const actor = state.actors[id];
  if (!actor) return null;
  return (
    <div className="flex items-center gap-2 rounded-2xl border border-line bg-ink-800/50 px-2.5 py-1.5">
      <Avatar initials={actor.initials} accent={actor.accent} emoji={actor.emoji} size="sm" />
      <div>
        <div className="text-[12px] font-semibold leading-tight">{actor.name}</div>
        <div className="text-[10px] text-mist-dim">{note ?? actor.role}</div>
      </div>
    </div>
  );
}

export function SignerHint({ actorId, children }: { actorId: ActorId; children?: ReactNode }) {
  const state = useDemoState();
  const actor = state.actors[actorId];
  if (!actor) return null;
  const isActive = state.activeActor === actorId;
  if (isActive) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-warn/20 bg-warn/[0.06] px-3 py-2 text-[12px] text-warn">
      <Icon name="alert" className="h-3.5 w-3.5" />
      <span>This action is signed by {actor.name}.</span>
      <button onClick={() => store.setActive(actorId)} className="rounded-lg border border-warn/30 px-2 py-0.5 text-[11px] font-semibold hover:bg-warn/10">
        Switch to {actor.name}
      </button>
      {children}
    </div>
  );
}

export function ContractBadge() {
  return (
    <Badge tone="cyan">
      <Icon name="bolt" className="h-3 w-3" /> Soroban
    </Badge>
  );
}
