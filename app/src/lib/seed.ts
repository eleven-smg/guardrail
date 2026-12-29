import { Keypair, PERIOD, ensureFunded, formatMoney, toStroops } from '@guardrail/sdk';

import { guardrail, refreshSoon, resetChainData, runTx, setReadSource, token } from './chain';
import { config } from './config';
import { createActor, store, type Actor } from './store';

export interface SeedStep {
  key: string;
  label: string;
  status: 'pending' | 'active' | 'done' | 'error';
  detail?: string;
}

export const SEED_STEPS: SeedStep[] = [
  { key: 'accounts', label: 'Create 4 demo identities in your browser', status: 'pending' },
  { key: 'fund', label: 'Fund them on Stellar testnet (Friendbot)', status: 'pending' },
  { key: 'usdc', label: 'Mint test USDC into the parent wallet', status: 'pending' },
  { key: 'policies', label: 'Create 3 on-chain spending policies', status: 'pending' },
  { key: 'vaults', label: 'Fund the policy vaults', status: 'pending' },
  { key: 'plans', label: 'Publish 2 merchant subscription plans', status: 'pending' },
  { key: 'subs', label: 'Opt into subscriptions', status: 'pending' },
  { key: 'done', label: 'Load the dashboard', status: 'pending' },
];

export const SEED_STEPS_CLEAN: SeedStep[] = SEED_STEPS.map((s) => ({ ...s }));

function withStep(steps: SeedStep[], key: string, patch: Partial<SeedStep>): SeedStep[] {
  return steps.map((s) => (s.key === key ? { ...s, ...patch } : s));
}

function freshSteps(): SeedStep[] {
  return SEED_STEPS.map((s) => ({ ...s, status: 'pending', detail: undefined }));
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------- in-flight / reset

class SeedCancelledError extends Error {
  constructor() {
    super('Judge Mode setup was cancelled because the demo was reset.');
    this.name = 'SeedCancelledError';
  }
}

let inflight: Promise<void> | null = null;
let runToken = 0;
let activeSteps: SeedStep[] = freshSteps();
const progressListeners = new Set<(steps: SeedStep[]) => void>();

function notifyProgress() {
  const snapshot = activeSteps.map((s) => ({ ...s }));
  for (const listener of [...progressListeners]) {
    try {
      listener(snapshot);
    } catch {
      /* a broken progress listener must not break seeding */
    }
  }
}

/** Concurrent calls join the same run and receive the same progress updates. */
export function seedDemo(onProgress: (steps: SeedStep[]) => void): Promise<void> {
  progressListeners.add(onProgress);

  if (inflight) {
    onProgress(activeSteps.map((s) => ({ ...s })));
    return inflight;
  }

  const tokenId = ++runToken;
  activeSteps = freshSteps();
  onProgress(activeSteps.map((s) => ({ ...s })));

  const run = (async () => {
    try {
      await doSeed(tokenId);
    } finally {
      if (tokenId === runToken) {
        inflight = null;
        progressListeners.clear();
      }
    }
  })();
  inflight = run;
  return run;
}

/** Wipe local browser keys, activity and cached chain data. A running seed is abandoned. */
export async function resetDemo(): Promise<void> {
  runToken += 1;
  inflight = null;
  activeSteps = freshSteps();
  progressListeners.clear();
  resetChainData();
  store.reset();
}

// ------------------------------------------------------------------- seeding

async function doSeed(tokenId: number): Promise<void> {
  const alive = () => tokenId === runToken;
  const ensureAlive = () => {
    if (!alive()) throw new SeedCancelledError();
  };
  const mark = (key: string, patch: Partial<SeedStep>) => {
    if (!alive()) return;
    activeSteps = withStep(activeSteps, key, patch);
    notifyProgress();
  };

  if (!config.isConfigured) {
    mark('accounts', { status: 'error', detail: 'Contract ids missing from app/src/deployments.json' });
    throw new Error('Guardrail is not configured: run the deploy script first (see README).');
  }

  // 1 — identities -----------------------------------------------------------
  mark('accounts', { status: 'active' });
  const existing = store.getState();
  const parent = existing.actors.parent ?? createActor('parent', 'Ada Reyes', 'Parent · owner', 'AR', '👩');
  const kid = existing.actors.kid ?? createActor('kid', 'Maya', 'Teen · spender', 'M', '🧒');
  const merchant = existing.actors.merchant ?? createActor('merchant', 'DemoShop', 'Merchant', 'DS', '🛍️');
  const agent = existing.actors.agent ?? createActor('agent', 'Scout', 'AI agent · spender', 'SC', '🤖');

  // Keep existing merchants (and their addresses) so resumed runs stay stable.
  const existingMerchant = (id: string) => existing.merchants.find((m) => m.id === id);
  const merchants = [
    { id: 'demo', name: 'DemoShop', address: merchant.address, note: 'Approved merchant', emoji: '🛍️' },
    {
      id: 'book',
      name: 'BookNook',
      address: existingMerchant('book')?.address ?? Keypair.random().publicKey(),
      note: 'Approved on the book policy',
      emoji: '📚',
    },
    {
      id: 'weather',
      name: 'WeatherAPI',
      address: existingMerchant('weather')?.address ?? Keypair.random().publicKey(),
      note: 'Pay-per-call API',
      emoji: '🌦️',
    },
    {
      id: 'corner',
      name: 'Corner Store',
      address: existingMerchant('corner')?.address ?? Keypair.random().publicKey(),
      note: 'Not on any allowlist',
      emoji: '🏪',
    },
  ];

  // Preserve existing policyIds / planIds / subIds; they are reconciled below.
  store.set({
    actors: { parent, kid, merchant, agent },
    merchants,
  });
  mark('accounts', { status: 'done', detail: '4 ed25519 keys generated locally' });

  // 2 — fund on testnet ------------------------------------------------------
  mark('fund', { status: 'active' });
  ensureAlive();
  // Four Friendbot calls in parallel: the testnet faucet handles them
  // concurrently, which cuts the cold-start seed time by ~15 seconds.
  const funded = await Promise.all(
    [parent, kid, merchant, agent].map(async (actor) => ({ actor, ok: await ensureFunded(actor.address) })),
  );
  ensureAlive();
  const failedFunding = funded.find((f) => !f.ok);
  if (failedFunding) {
    mark('fund', { status: 'error', detail: `Friendbot did not fund ${failedFunding.actor.name}` });
    throw new Error(
      `Friendbot could not fund ${failedFunding.actor.name}. Testnet Friendbot is rate limited — wait a few seconds and retry.`,
    );
  }
  mark('fund', { status: 'done', detail: '4 accounts live on testnet' });

  // 3 — test USDC ------------------------------------------------------------
  mark('usdc', { status: 'active' });
  ensureAlive();
  // TokenClient reads use its current source account; make sure it is the funded parent.
  setReadSource(parent.address);
  const USDC_NEEDED = toStroops(200);
  const ensureUsdc = async (actor: Actor): Promise<{ balance: bigint; minted: boolean; error?: string }> => {
    let balance = 0n;
    let minted = false;
    let error: string | undefined;
    try {
      balance = await token.balance(actor.address);
      if (balance < USDC_NEEDED) {
        const tx = await token.prepareFaucet(actor.address);
        await token.signAndSend(tx, Keypair.fromSecret(actor.secret));
        minted = true;
        balance = await token.balance(actor.address);
      }
    } catch (err) {
      error = (err as Error)?.message ?? String(err);
      // Faucet cooldown is harmless when the wallet is already funded — verify the real balance.
      try {
        setReadSource(parent.address);
        balance = await token.balance(actor.address);
      } catch (readErr) {
        const readMessage = (readErr as Error)?.message ?? String(readErr);
        error = `${error}; balance re-check failed: ${readMessage}`;
      }
    }
    return { balance, minted, error };
  };

  const parentUsdc = await ensureUsdc(parent);
  ensureAlive();
  if (parentUsdc.balance < USDC_NEEDED) {
    mark('usdc', {
      status: 'error',
      detail: `Parent wallet balance is ${formatMoney(parentUsdc.balance, 'USDC')} TUSD`,
    });
    throw new Error(
      `Could not mint test USDC from the TUSD faucet: ${parentUsdc.error ?? 'balance is below the required amount'}`,
    );
  }
  mark('usdc', {
    status: 'done',
    detail: parentUsdc.minted
      ? '10,000 test USDC minted'
      : `Wallet already funded (${formatMoney(parentUsdc.balance, 'USDC')} TUSD)`,
  });
  // Maya mints her own test USDC in parallel with policy creation so she can
  // fund the policy vaults while the parent's create-policy sequence runs.
  const kidUsdcTask = ensureUsdc(kid);

  // 4-6 — policies + vaults and plans run in parallel. Policies are created by
  // the parent; vaults are topped up by Maya as soon as each policy exists, so
  // the two source-account sequences pipeline instead of running end-to-end.
  mark('policies', { status: 'active' });
  mark('plans', { status: 'active' });
  ensureAlive();
  const expiry = Math.floor(Date.now() / 1000) + 90 * 86_400;
  const bookMerchantAddress = merchants.find((m) => m.id === 'book')!.address;
  const policySpecs = [
    {
      key: 'weekly',
      label: 'Maya — weekly allowance',
      subject: kid.address,
      perTx: toStroops(10),
      periodCap: toStroops(20),
      period: PERIOD.WEEK,
      allowAll: false,
      allowlist: [merchant.address],
      fund: toStroops(40),
      expires: expiry,
    },
    {
      key: 'books',
      label: 'Maya — book budget',
      subject: kid.address,
      perTx: toStroops(15),
      periodCap: toStroops(25),
      period: PERIOD.MONTH,
      allowAll: false,
      allowlist: [merchant.address, bookMerchantAddress],
      fund: toStroops(25),
      expires: expiry,
    },
    {
      key: 'agent',
      label: 'Scout — API budget',
      subject: agent.address,
      perTx: toStroops(2),
      periodCap: toStroops(20),
      period: PERIOD.MONTH,
      allowAll: true,
      allowlist: [],
      fund: toStroops(20),
      expires: Math.floor(Date.now() / 1000) + 60 * 86_400,
    },
  ];
  const planSpecs = [
    { name: 'DemoShop Pro', price: toStroops(5), period: PERIOD.MONTH },
    { name: 'DemoShop Plus', price: toStroops(9), period: PERIOD.MONTH },
  ];

  type Deferred<T> = { promise: Promise<T>; resolve: (value: T) => void; reject: (reason?: unknown) => void };
  const deferred = <T,>(): Deferred<T> => {
    let resolve!: (value: T) => void;
    let reject!: (reason?: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  };
  const policyIdDeferred = policySpecs.map(() => deferred<string>());

  const plansTask = (async () => {
    const existingPlans = await guardrail.listPlans(merchant.address, parent.address).catch(() => []);
    ensureAlive();
    const usedPlanIds = new Set<string>();
    const resolvedPlanIds: string[] = [];
    const nextPlanIds = [...store.getState().planIds];
    let createdPlans = 0;
    for (let i = 0; i < planSpecs.length; i++) {
      const spec = planSpecs[i];
      const match = existingPlans.find(
        (p) =>
          !usedPlanIds.has(p.id.toString()) &&
          p.name === spec.name &&
          p.price === spec.price &&
          p.periodSeconds === spec.period,
      );
      let planId: string;
      if (match) {
        planId = match.id.toString();
      } else {
        ensureAlive();
        const res = await runTx(
          (actor) => guardrail.prepareCreatePlan(actor.address, config.tokenId, spec.name, spec.price, spec.period),
          merchant,
          { actorId: 'merchant', kind: 'plan', title: 'Plan published', detail: `${spec.name} · ${formatMoney(spec.price, 'USDC')}/mo` },
        );
        ensureAlive();
        planId = String(res.value);
        createdPlans++;
      }
      usedPlanIds.add(planId);
      resolvedPlanIds.push(planId);
      nextPlanIds[i] = planId;
      store.set({ planIds: [...nextPlanIds] });
    }
    mark('plans', {
      status: 'done',
      detail: createdPlans === 0 ? '2 subscription plans already published' : `${resolvedPlanIds.length} subscription plans published`,
    });
    return { resolvedPlanIds, createdPlans };
  })();

  const policiesTask = (async () => {
    try {
      const existingPolicies = await guardrail.listPolicies(parent.address, parent.address).catch(() => []);
      ensureAlive();
      const usedPolicyIds = new Set<string>();
      const resolvedPolicyIds: string[] = [];
      const nextPolicyIds = [...store.getState().policyIds];
      let createdPolicies = 0;
      for (let i = 0; i < policySpecs.length; i++) {
        const spec = policySpecs[i];
        const match = existingPolicies.find(
          (p) =>
            !p.revoked &&
            !usedPolicyIds.has(p.id.toString()) &&
            p.label === spec.label &&
            p.subject === spec.subject &&
            p.perTxCap === spec.perTx &&
            p.periodCap === spec.periodCap,
        );
        let policyId: string;
        if (match) {
          policyId = match.id.toString();
        } else {
          ensureAlive();
          const res = await runTx(
            (actor) =>
              guardrail.prepareCreatePolicy(
                {
                  owner: actor.address,
                  subject: spec.subject,
                  token: config.tokenId,
                  label: spec.label,
                  perTxCap: spec.perTx,
                  periodCap: spec.periodCap,
                  periodSeconds: spec.period,
                  allowAllMerchants: spec.allowAll,
                  allowlist: spec.allowlist,
                  expiresAt: spec.expires,
                },
                actor.address,
              ),
            parent,
            { actorId: 'parent', kind: 'policy', title: 'Policy created', detail: spec.label },
          );
          ensureAlive();
          policyId = String(res.value);
          createdPolicies++;
        }
        usedPolicyIds.add(policyId);
        resolvedPolicyIds.push(policyId);
        nextPolicyIds[i] = policyId;
        store.set({ policyIds: [...nextPolicyIds] });
        policyIdDeferred[i].resolve(policyId);
      }
      mark('policies', {
        status: 'done',
        detail: createdPolicies === 0 ? '3 policies already live on-chain' : `${resolvedPolicyIds.length} policies live on-chain`,
      });
      return resolvedPolicyIds;
    } catch (err) {
      for (const d of policyIdDeferred) d.reject(err);
      throw err;
    }
  })();

  const vaultsTask = (async () => {
    mark('vaults', { status: 'active' });
    ensureAlive();
    const kidUsdc = await kidUsdcTask;
    ensureAlive();
    if (kidUsdc.balance < toStroops(85)) {
      mark('vaults', { status: 'error', detail: 'Maya could not mint test USDC' });
      throw new Error(
        `Could not mint test USDC for the vault top-up: ${kidUsdc.error ?? 'Maya wallet balance is below the required amount'}`,
      );
    }
    let fundedAny = false;
    for (let i = 0; i < policySpecs.length; i++) {
      const spec = policySpecs[i];
      const policyId = await policyIdDeferred[i].promise;
      ensureAlive();
      const onChain = await guardrail.getPolicy(BigInt(policyId), parent.address);
      ensureAlive();
      const needed = spec.fund - onChain.balance;
      if (needed <= 0n) continue;
      ensureAlive();
      await runTx(
        (actor) => guardrail.prepareFund(BigInt(policyId), actor.address, needed),
        kid,
        {
          actorId: 'kid',
          kind: 'fund',
          title: 'Vault funded',
          detail: spec.label,
          amount: formatMoney(needed, 'USDC'),
          policyId,
        },
      );
      ensureAlive();
      fundedAny = true;
    }
    mark('vaults', {
      status: 'done',
      detail: fundedAny ? '$85 locked in policy vaults' : 'Policy vaults already funded',
    });
    return true;
  })();

  const [{ resolvedPlanIds, createdPlans }, resolvedPolicyIds] = await Promise.all([plansTask, policiesTask, vaultsTask]);
  ensureAlive();
  void createdPlans;

  // 7 — subscriptions --------------------------------------------------------
  mark('subs', { status: 'active' });
  ensureAlive();
  const [parentSubs, kidSubs] = await Promise.all([
    guardrail.listSubscriptions(parent.address, parent.address).catch(() => []),
    guardrail.listSubscriptions(kid.address, parent.address).catch(() => []),
  ]);
  ensureAlive();
  const existingSubs = [...parentSubs, ...kidSubs];
  const usedSubIds = new Set<string>();
  const nextSubIds = [...store.getState().subIds];
  let createdSubs = 0;
  // Sequential on purpose: both subscribe calls write the shared SubCount key,
  // and two Soroban transactions touching the same storage key in one ledger
  // can collide. Parent signs Pro; Maya (the policy subject) signs Plus.
  const resolvedSubIds: string[] = [];
  for (let i = 0; i < resolvedPlanIds.length; i++) {
    const planId = BigInt(resolvedPlanIds[i]);
    const policyId = resolvedPolicyIds[i];
    const match = existingSubs.find(
      (s) =>
        s.active &&
        !usedSubIds.has(s.id.toString()) &&
        s.planId === planId &&
        s.policyId === BigInt(policyId),
    );
    if (match) {
      usedSubIds.add(match.id.toString());
      resolvedSubIds.push(match.id.toString());
      continue;
    }
    const subscriber = i === 0 ? parent : kid;
    ensureAlive();
    const res = await runTx(
      (actor) => guardrail.prepareSubscribe(actor.address, planId, BigInt(policyId)),
      subscriber,
      { actorId: subscriber.id, kind: 'subscribe', title: 'Subscription activated', detail: planSpecs[i].name, policyId },
    );
    ensureAlive();
    createdSubs++;
    const subId = String(res.value);
    usedSubIds.add(subId);
    resolvedSubIds.push(subId);
    nextSubIds[i] = subId;
    store.set({ subIds: [...nextSubIds] });
  }
  ensureAlive();
  resolvedSubIds.forEach((subId, i) => {
    nextSubIds[i] = subId;
  });
  store.set({ subIds: [...nextSubIds] });
  mark('subs', {
    status: 'done',
    detail: createdSubs === 0 ? '2 subscriptions already ready to charge' : '2 subscriptions ready to charge',
  });

  // 8 — done -----------------------------------------------------------------
  mark('done', { status: 'active' });
  ensureAlive();
  store.set({ seededAt: Date.now(), activeActor: 'parent' });
  store.addActivity({
    actorId: 'system',
    kind: 'setup',
    title: 'Judge Mode ready',
    detail: 'Parent, teen, merchant and AI agent are live on Stellar testnet.',
    status: 'success',
  });
  await refreshSoon(400);
  mark('done', { status: 'done', detail: 'Dashboard loaded' });
}
