import { Keypair } from '@stellar/stellar-sdk';
import { useSyncExternalStore } from 'react';

export type ActorId = 'parent' | 'kid' | 'merchant' | 'agent';

export interface Actor {
  id: ActorId;
  name: string;
  role: string;
  secret: string;
  address: string;
  accent: string;
  initials: string;
  emoji: string;
}

export interface Merchant {
  id: string;
  name: string;
  address: string;
  note: string;
  emoji: string;
}

export type ActivityKind =
  | 'setup'
  | 'policy'
  | 'fund'
  | 'spend'
  | 'charge'
  | 'subscribe'
  | 'pause'
  | 'resume'
  | 'revoke'
  | 'plan'
  | 'faucet'
  | 'withdraw';

export interface ActivityItem {
  id: string;
  at: number;
  actorId: ActorId | 'system';
  kind: ActivityKind;
  title: string;
  detail: string;
  amount?: string;
  policyId?: string;
  merchantId?: string;
  txHash?: string;
  status: 'pending' | 'success' | 'rejected';
  code?: number;
  errorName?: string;
  hint?: string;
  simulatedOnly?: boolean;
}

export interface DemoState {
  version: 1;
  actors: Partial<Record<ActorId, Actor>>;
  activeActor: ActorId;
  merchants: Merchant[];
  policyIds: string[];
  planIds: string[];
  subIds: string[];
  activity: ActivityItem[];
  seededAt?: number;
}

const STORAGE_KEY = 'guardrail.demo.v1';

const ACCENTS: Record<ActorId, string> = {
  parent: 'from-violet-500 to-fuchsia-500',
  kid: 'from-cyan-400 to-sky-500',
  merchant: 'from-amber-400 to-orange-500',
  agent: 'from-emerald-400 to-teal-500',
};

export function createActor(id: ActorId, name: string, role: string, initials: string, emoji: string): Actor {
  const kp = Keypair.random();
  return {
    id,
    name,
    role,
    secret: kp.secret(),
    address: kp.publicKey(),
    accent: ACCENTS[id],
    initials,
    emoji,
  };
}

export const EMPTY_STATE: DemoState = {
  version: 1,
  actors: {},
  activeActor: 'parent',
  merchants: [],
  policyIds: [],
  planIds: [],
  subIds: [],
  activity: [],
};

function load(): DemoState {
  if (typeof localStorage === 'undefined') return EMPTY_STATE;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return EMPTY_STATE;
    const parsed = JSON.parse(raw) as DemoState;
    if (parsed.version !== 1) return EMPTY_STATE;
    return { ...EMPTY_STATE, ...parsed };
  } catch {
    return EMPTY_STATE;
  }
}

let state: DemoState = load();
const listeners = new Set<() => void>();

function persist() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    /* storage full / disabled — the demo still works in memory */
  }
}

function emit() {
  persist();
  for (const l of listeners) l();
}

export const store = {
  getState: () => state,
  subscribe(fn: () => void) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  set(patch: Partial<DemoState> | ((s: DemoState) => Partial<DemoState>)) {
    const next = typeof patch === 'function' ? patch(state) : patch;
    state = { ...state, ...next };
    emit();
  },
  setActor(actor: Actor) {
    state = { ...state, actors: { ...state.actors, [actor.id]: actor } };
    emit();
  },
  setActive(id: ActorId) {
    state = { ...state, activeActor: id };
    emit();
  },
  addActivity(item: Omit<ActivityItem, 'id' | 'at'> & { id?: string }): string {
    const id = item.id ?? `a_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const entry: ActivityItem = { ...item, id, at: Date.now() };
    state = { ...state, activity: [entry, ...state.activity].slice(0, 200) };
    emit();
    return id;
  },
  updateActivity(id: string, patch: Partial<ActivityItem>) {
    state = {
      ...state,
      activity: state.activity.map((a) => (a.id === id ? { ...a, ...patch } : a)),
    };
    emit();
  },
  reset() {
    state = { ...EMPTY_STATE };
    emit();
  },
};

export function useDemoState(): DemoState {
  return useSyncExternalStore(store.subscribe, store.getState, () => EMPTY_STATE);
}

export function activeActor(s: DemoState): Actor | undefined {
  return s.actors[s.activeActor];
}

export function actorByAddress(s: DemoState, address: string): Actor | undefined {
  return Object.values(s.actors).find((a) => a?.address === address);
}

export function isSeeded(s: DemoState): boolean {
  return Boolean(s.seededAt && s.actors.parent && s.actors.kid && s.actors.merchant);
}
