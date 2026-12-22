import { useCallback, useEffect, useState } from 'react';

import { shortAddr } from '@guardrail/sdk';

import { Layout, Logo, type View } from './components/Layout';
import { Badge, Button, Card, Icon, Spinner, Toaster, toast } from './components/ui';
import { refresh, refreshSoon } from './lib/chain';
import { config } from './lib/config';
import { SEED_STEPS_CLEAN, seedDemo, type SeedStep } from './lib/seed';
import { isSeeded, store, useDemoState } from './lib/store';
import { About } from './pages/About';
import { Activity } from './pages/Activity';
import { Allowance } from './pages/Allowance';
import { Checkout } from './pages/Checkout';
import { Dashboard } from './pages/Dashboard';
import { Subscriptions } from './pages/Subscriptions';

const VIEWS: View[] = ['dashboard', 'allowance', 'checkout', 'subscriptions', 'activity', 'about'];

function viewFromHash(): View {
  const h = window.location.hash.replace(/^#\/?/, '');
  return (VIEWS as string[]).includes(h) ? (h as View) : 'dashboard';
}

export function App() {
  const state = useDemoState();
  const [view, setView] = useState<View>(viewFromHash);
  const [seeding, setSeeding] = useState(false);
  const [steps, setSteps] = useState<SeedStep[] | null>(null);
  const seeded = isSeeded(state);

  const navigate = useCallback((v: View) => {
    setView(v);
    window.location.hash = `#/${v}`;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  useEffect(() => {
    const onHash = () => setView(viewFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  // Live chain data whenever we are in the app.
  useEffect(() => {
    if (!seeded || !config.isConfigured) return;
    let cancelled = false;
    const tick = async () => {
      if (cancelled || document.hidden) return;
      try {
        await refresh();
      } catch {
        /* surfaced in chain state */
      }
    };
    tick();
    const interval = setInterval(tick, 20_000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [seeded, state.actors.parent?.address]);

  // Refresh immediately when the active signer changes (read source changes).
  useEffect(() => {
    if (seeded && config.isConfigured) refreshSoon(50).catch(() => undefined);
  }, [seeded, state.activeActor]);

  async function startSeed() {
    if (seeding) return;
    setSeeding(true);
    setSteps(SEED_STEPS_CLEAN);
    try {
      await seedDemo(setSteps);
      toast.success('Judge Mode is live', 'Four testnet accounts, three policies and two subscriptions are on-chain.');
      navigate('dashboard');
    } catch (err) {
      const message = (err as Error)?.message ?? String(err);
      toast.error('Judge Mode hit a snag', message.slice(0, 220));
    } finally {
      setSeeding(false);
    }
  }

  if (!config.isConfigured) {
    return (
      <>
        <NotConfigured />
        <Toaster />
      </>
    );
  }

  if (!seeded || seeding) {
    return (
      <>
        <Landing onStart={startSeed} seeding={seeding} steps={steps ?? []} />
        <Toaster />
      </>
    );
  }

  return (
    <>
      <Layout view={view} onNavigate={navigate}>
        {view === 'dashboard' && <Dashboard onNavigate={navigate} />}
        {view === 'allowance' && <Allowance onNavigate={navigate} />}
        {view === 'checkout' && <Checkout onNavigate={navigate} />}
        {view === 'subscriptions' && <Subscriptions onNavigate={navigate} />}
        {view === 'activity' && <Activity />}
        {view === 'about' && <About onNavigate={navigate} />}
      </Layout>
      <Toaster />
    </>
  );
}

function NotConfigured() {
  return (
    <div className="mx-auto flex min-h-dvh max-w-2xl flex-col justify-center px-5 py-16">
      <Logo />
      <h1 className="mt-6 text-3xl font-extrabold tracking-tight">Guardrail needs contract addresses</h1>
      <p className="mt-3 text-[14px] leading-relaxed text-mist">
        The deployed testnet ids in <code className="mono rounded bg-ink-800 px-1.5 py-0.5">app/src/deployments.json</code>{' '}
        are empty. Run the deploy script from the repository root to deploy the contracts and write the ids:
      </p>
      <pre className="mono mt-4 overflow-x-auto rounded-2xl border border-line bg-ink-900 p-4 text-[12px] leading-relaxed text-chalk">
{`npm install
npm run deploy        # builds wasm, deploys guardrail + dUSDC to testnet
npm run dev           # start the app`}
      </pre>
      <p className="mt-4 text-[12.5px] leading-relaxed text-mist-dim">
        Or set <code className="mono">VITE_CONTRACT_ID</code> and <code className="mono">VITE_TOKEN_ID</code> at build
        time. See the README for details.
      </p>
    </div>
  );
}

// ------------------------------------------------------------------- landing

const FEATURES: { icon: 'shield' | 'bag' | 'repeat' | 'bolt' | 'users' | 'robot'; title: string; body: string }[] = [
  {
    icon: 'users',
    title: 'Allowances that enforce themselves',
    body: 'Give a teen a weekly budget and a list of approved shops. No app decides for them — the contract does.',
  },
  {
    icon: 'robot',
    title: 'Budgets for AI agents',
    body: 'Cap what an autonomous agent can spend per call and per month. Revoke it with one transaction.',
  },
  {
    icon: 'repeat',
    title: 'Subscriptions with a hard ceiling',
    body: 'Merchants pull recurring charges, but a price hike above the signed cap is rejected on-chain.',
  },
  {
    icon: 'bolt',
    title: 'Instant pause & revoke',
    body: 'Pause stops spending immediately. Revoke is permanent and refunds whatever is left in the vault.',
  },
  {
    icon: 'shield',
    title: 'Funds never leave your control',
    body: 'Each policy has its own vault. The merchant is paid inside the same call that validates the rules.',
  },
  {
    icon: 'bag',
    title: 'Rules you can actually click',
    body: 'This demo ships four signers — parent, teen, merchant and agent — so you can try every side in one tab.',
  },
];

function Landing({ onStart, seeding, steps }: { onStart: () => void; seeding: boolean; steps: SeedStep[] }) {
  const state = useDemoState();
  const hasOldActors = Boolean(state.actors.parent);

  return (
    <div className="relative overflow-hidden">
      <div className="pointer-events-none absolute inset-0 grid-lines opacity-60 [mask-image:radial-gradient(ellipse_at_top,black,transparent_70%)]" />

      <header className="relative mx-auto flex w-full max-w-6xl items-center justify-between px-5 pt-6">
        <Logo />
        <div className="flex items-center gap-2">
          <Badge tone="cyan">Stellar testnet</Badge>
          <a
            href={`https://github.com`}
            onClick={(e) => e.preventDefault()}
            className="hidden text-[12.5px] text-mist hover:text-chalk sm:inline"
            aria-hidden
          >
            v1.0.0
          </a>
        </div>
      </header>

      <main className="relative mx-auto w-full max-w-6xl px-5 pb-20 pt-14 sm:pt-20">
        <div className="grid items-center gap-10 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)]">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-accent/25 bg-accent/10 px-3 py-1 text-[11.5px] font-semibold text-accent-soft">
              <Icon name="sparkles" className="h-3.5 w-3.5" />
              Programmable spending rules on Stellar
            </div>
            <h1 className="mt-5 text-[38px] font-extrabold leading-[1.05] tracking-tight sm:text-[54px]">
              Set the rules once.{' '}
              <span className="bg-gradient-to-r from-accent-soft via-fuchsia-300 to-cyan bg-clip-text text-transparent">
                Money follows them.
              </span>
            </h1>
            <p className="mt-5 max-w-xl text-[15px] leading-relaxed text-mist sm:text-[16px]">
              Guardrail is a consumer-grade policy engine for Stellar. Allowances, per-purchase and monthly caps,
              merchant allowlists, subscriptions and instant revoke — enforced by a Soroban contract, not by an app
              that can be changed or bypassed.
            </p>

            <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:items-center">
              <Button onClick={onStart} loading={seeding} className="!px-6 !py-3.5 !text-[15px]">
                {!seeding && <Icon name="sparkles" className="h-4 w-4" />}
                {seeding ? 'Setting up Judge Mode…' : hasOldActors ? 'Continue with Judge Mode' : 'Launch Judge Mode'}
              </Button>
              <div className="text-[12px] leading-snug text-mist-dim">
                Creates 4 throwaway testnet wallets, funds them from Friendbot, and publishes 3 policies + 2
                subscriptions in about 30 seconds. No keys to install.
              </div>
            </div>

            <div className="mt-6 flex flex-wrap gap-2">
              <span className="chip">
                <Icon name="check" className="h-3 w-3 text-good" /> Real contract enforcement
              </span>
              <span className="chip">
                <Icon name="check" className="h-3 w-3 text-good" /> No backend required
              </span>
              <span className="chip">
                <Icon name="check" className="h-3 w-3 text-good" /> Test USDC (demo) only
              </span>
            </div>
          </div>

          {/* Right: setup / preview card */}
          <Card className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-line/70 px-5 py-3.5">
              <div className="flex items-center gap-2">
                <span className={`h-2 w-2 rounded-full ${seeding ? 'animate-pulse bg-warn' : 'bg-good'}`} />
                <span className="text-[13px] font-bold">{seeding ? 'Setting up your demo' : 'Judge Mode'}</span>
              </div>
              <span className="font-mono text-[10.5px] text-mist-dim">{config.contractId ? shortAddr(config.contractId, 5) : 'not deployed'}</span>
            </div>

            {seeding || steps.some((s) => s.status !== 'pending') ? (
              <ul className="space-y-1 p-3">
                {steps.map((s) => (
                  <li
                    key={s.key}
                    className={`flex items-start gap-3 rounded-xl px-3 py-2.5 transition ${
                      s.status === 'active' ? 'bg-accent/[0.08]' : ''
                    }`}
                  >
                    <span
                      className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full border text-[10px] ${
                        s.status === 'done'
                          ? 'border-good/40 bg-good/15 text-good'
                          : s.status === 'active'
                            ? 'border-accent/50 bg-accent/15 text-accent-soft'
                            : s.status === 'error'
                              ? 'border-bad/40 bg-bad/15 text-bad'
                              : 'border-line text-mist-dim'
                      }`}
                    >
                      {s.status === 'done' ? (
                        <Icon name="check" className="h-3 w-3" />
                      ) : s.status === 'active' ? (
                        <Spinner className="h-3 w-3" />
                      ) : s.status === 'error' ? (
                        <Icon name="x" className="h-3 w-3" />
                      ) : (
                        '·'
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className={`text-[12.5px] font-medium ${s.status === 'pending' ? 'text-mist-dim' : 'text-chalk'}`}>
                        {s.label}
                      </div>
                      {s.detail && (
                        <div className={`mt-0.5 text-[11px] leading-snug ${s.status === 'error' ? 'text-bad' : 'text-mist-dim'}`}>
                          {s.detail}
                        </div>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="p-5">
                <div className="text-[12.5px] font-semibold text-chalk">What gets created</div>
                <ul className="mt-3 space-y-2.5">
                  {[
                    ['👩', 'Ada (parent)', 'Creates policies, funds vaults, can pause or revoke.'],
                    ['🧒', 'Maya (teen)', 'Spends from two policies: weekly allowance + book budget.'],
                    ['🤖', 'Scout (AI agent)', 'Has a $2 / purchase, $20 / month API budget.'],
                    ['🛍️', 'DemoShop (merchant)', 'Publishes plans and pulls recurring charges.'],
                  ].map(([emoji, title, body]) => (
                    <li key={title} className="flex items-start gap-3 rounded-2xl border border-line bg-ink-900/50 px-3 py-2.5">
                      <span className="text-lg">{emoji}</span>
                      <div>
                        <div className="text-[12.5px] font-semibold">{title}</div>
                        <div className="text-[11.5px] leading-snug text-mist-dim">{body}</div>
                      </div>
                    </li>
                  ))}
                </ul>
                <button
                  onClick={onStart}
                  disabled={seeding}
                  className="btn-primary mt-4 w-full !py-3"
                >
                  <Icon name="sparkles" className="h-4 w-4" /> {seeding ? 'Working…' : 'Create demo accounts & policies'}
                </button>
                <p className="mt-2 text-center text-[10.5px] text-mist-dim">
                  Wallets are generated in this browser and saved to localStorage. Refreshing keeps them.
                </p>
              </div>
            )}
          </Card>
        </div>

        <section className="mt-20">
          <div className="mb-5 flex items-end justify-between gap-4">
            <div>
              <div className="label">Why Guardrail</div>
              <h2 className="mt-1 text-[24px] font-extrabold tracking-tight">Policy checks the only path to your money</h2>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((f) => (
              <Card key={f.title} className="card-hover p-5">
                <div className="grid h-10 w-10 place-items-center rounded-2xl border border-accent/25 bg-accent/10 text-accent-soft">
                  <Icon name={f.icon} className="h-5 w-5" />
                </div>
                <h3 className="mt-3 text-[14px] font-bold">{f.title}</h3>
                <p className="mt-1.5 text-[12.5px] leading-relaxed text-mist">{f.body}</p>
              </Card>
            ))}
          </div>
        </section>

        <section className="mt-14 grid gap-3 sm:grid-cols-3">
          {[
            ['3', 'live policies in Judge Mode'],
            ['24', 'documented contract error codes'],
            ['0', 'backends that can block a rule'],
          ].map(([n, label]) => (
            <div key={label} className="rounded-2xl border border-line bg-ink-900/50 px-4 py-4">
              <div className="text-2xl font-extrabold tracking-tight text-chalk">{n}</div>
              <div className="mt-0.5 text-[12px] text-mist-dim">{label}</div>
            </div>
          ))}
        </section>
      </main>

      <footer className="relative border-t border-line/60 py-6 text-center text-[11.5px] text-mist-dim">
        Guardrail · MIT licensed · Built for Stellar Hacks: Full Orbit · Testnet only, no real funds
      </footer>
    </div>
  );
}
