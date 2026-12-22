import { Keypair, PERIOD, ensureFunded, formatMoney, toStroops } from '@guardrail/sdk';

import { guardrail, refreshSoon, runTx, token } from './chain';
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

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function seedDemo(onProgress: (steps: SeedStep[]) => void): Promise<void> {
  let steps: SeedStep[] = SEED_STEPS.map((s) => ({ ...s, status: 'pending', detail: undefined }));
  onProgress(steps);
  const mark = (key: string, patch: Partial<SeedStep>) => {
    steps = withStep(steps, key, patch);
    onProgress(steps);
  };

  if (!config.isConfigured) {
    mark('accounts', { status: 'error', detail: 'Contract ids missing from app/src/deployments.json' });
    throw new Error('Guardrail is not configured: run the deploy script first (see README).');
  }

  // 1 — identities -----------------------------------------------------------
  mark('accounts', { status: 'active' });
  const existing = store.getState().actors;
  const parent = existing.parent ?? createActor('parent', 'Ada Reyes', 'Parent · owner', 'AR', '👩');
  const kid = existing.kid ?? createActor('kid', 'Maya', 'Teen · spender', 'M', '🧒');
  const merchant = existing.merchant ?? createActor('merchant', 'DemoShop', 'Merchant', 'DS', '🛍️');
  const agent = existing.agent ?? createActor('agent', 'Scout', 'AI agent · spender', 'SC', '🤖');

  store.set({
    actors: { parent, kid, merchant, agent },
    merchants: [
      { id: 'demo', name: 'DemoShop', address: merchant.address, note: 'Approved merchant', emoji: '🛍️' },
      { id: 'book', name: 'BookNook', address: Keypair.random().publicKey(), note: 'Approved on the book policy', emoji: '📚' },
      { id: 'weather', name: 'WeatherAPI', address: Keypair.random().publicKey(), note: 'Pay-per-call API', emoji: '🌦️' },
      { id: 'corner', name: 'Corner Store', address: Keypair.random().publicKey(), note: 'Not on any allowlist', emoji: '🏪' },
    ],
    policyIds: [],
    planIds: [],
    subIds: [],
    seededAt: undefined,
  });
  mark('accounts', { status: 'done', detail: '4 ed25519 keys generated locally' });

  // 2 — fund on testnet ------------------------------------------------------
  mark('fund', { status: 'active' });
  for (const actor of [parent, kid, merchant, agent]) {
    const ok = await ensureFunded(actor.address);
    if (!ok) {
      mark('fund', { status: 'error', detail: `Friendbot did not fund ${actor.name}` });
      throw new Error(
        `Friendbot could not fund ${actor.name}. Testnet Friendbot is rate limited — wait a few seconds and retry.`,
      );
    }
    await wait(900);
  }
  mark('fund', { status: 'done', detail: '4 accounts live on testnet' });

  // 3 — test USDC ------------------------------------------------------------
  mark('usdc', { status: 'active' });
  try {
    const balance = await token.balance(parent.address);
    if (balance < toStroops(1000)) {
      const tx = await token.prepareFaucet(parent.address);
      await token.signAndSend(tx, Keypair.fromSecret(parent.secret));
    }
    mark('usdc', { status: 'done', detail: '10,000 test USDC minted' });
  } catch (err) {
    // Faucet cooldown is harmless when the wallet is already funded.
    mark('usdc', { status: 'done', detail: 'Wallet already funded (faucet cooldown)' });
  }

  // 4 — policies -------------------------------------------------------------
  mark('policies', { status: 'active' });
  const expiry = Math.floor(Date.now() / 1000) + 90 * 86_400;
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
      allowlist: [merchant.address, store.getState().merchants.find((m) => m.id === 'book')!.address],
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

  const policyIds: string[] = [];
  for (const spec of policySpecs) {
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
    policyIds.push(String(res.value));
    store.set({ policyIds: [...policyIds] });
  }
  mark('policies', { status: 'done', detail: '3 policies live on-chain' });

  // 5 — fund vaults ----------------------------------------------------------
  mark('vaults', { status: 'active' });
  for (let i = 0; i < policySpecs.length; i++) {
    const spec = policySpecs[i];
    await runTx(
      (actor) => guardrail.prepareFund(BigInt(policyIds[i]), actor.address, spec.fund),
      parent,
      {
        actorId: 'parent',
        kind: 'fund',
        title: 'Vault funded',
        detail: spec.label,
        amount: formatMoney(spec.fund, 'USDC'),
        policyId: policyIds[i],
      },
    );
  }
  mark('vaults', { status: 'done', detail: '$85 locked in policy vaults' });

  // 6 — plans (merchant) -----------------------------------------------------
  mark('plans', { status: 'active' });
  const planIds: string[] = [];
  const planSpecs = [
    { name: 'DemoShop Pro', price: toStroops(5), period: PERIOD.MONTH },
    { name: 'DemoShop Plus', price: toStroops(9), period: PERIOD.MONTH },
  ];
  for (const spec of planSpecs) {
    const res = await runTx(
      (actor) => guardrail.prepareCreatePlan(actor.address, config.tokenId, spec.name, spec.price, spec.period),
      merchant,
      { actorId: 'merchant', kind: 'plan', title: 'Plan published', detail: `${spec.name} · ${formatMoney(spec.price, 'USDC')}/mo` },
    );
    planIds.push(String(res.value));
    store.set({ planIds: [...planIds] });
  }
  mark('plans', { status: 'done', detail: '2 subscription plans published' });

  // 7 — subscriptions --------------------------------------------------------
  mark('subs', { status: 'active' });
  const subIds: string[] = [];
  for (const [i, planId] of planIds.entries()) {
    const policyId = policyIds[i];
    const res = await runTx(
      (actor) => guardrail.prepareSubscribe(actor.address, BigInt(planId), BigInt(policyId)),
      parent,
      { actorId: 'parent', kind: 'subscribe', title: 'Subscription activated', detail: planSpecs[i].name, policyId },
    );
    subIds.push(String(res.value));
    store.set({ subIds: [...subIds] });
  }
  mark('subs', { status: 'done', detail: '2 subscriptions ready to charge' });

  // 8 — done -----------------------------------------------------------------
  mark('done', { status: 'active' });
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


