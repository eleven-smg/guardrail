import { useCallback, useEffect, useState } from 'react';

import { Layout, Logo, type View } from './components/Layout';
import { Toaster, toast } from './components/ui';
import { refresh, refreshSoon } from './lib/chain';
import { config } from './lib/config';
import { SEED_STEPS_CLEAN, seedDemo, type SeedStep } from './lib/seed';
import { isSeeded, useDemoState } from './lib/store';
import { About } from './pages/About';
import { Activity } from './pages/Activity';
import { Allowance } from './pages/Allowance';
import { Checkout } from './pages/Checkout';
import { Dashboard } from './pages/Dashboard';
import { Landing } from './pages/Landing';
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
npm run deploy        # builds wasm, deploys guardrail + TUSD to testnet
npm run dev           # start the app`}
      </pre>
      <p className="mt-4 text-[12.5px] leading-relaxed text-mist-dim">
        Or set <code className="mono">VITE_CONTRACT_ID</code> and <code className="mono">VITE_TOKEN_ID</code> at build
        time. See the README for details.
      </p>
    </div>
  );
}


