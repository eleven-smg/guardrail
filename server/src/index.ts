import Fastify from 'fastify'
import { relayer } from './relayer'
import { faucet } from './faucet'

const app = Fastify({ logger: false })

// Health check
app.get('/api/health', async () => ({
  status: 'ok',
  timestamp: new Date().toISOString(),
  network: 'testnet'
}))

// Stats
app.get('/api/stats', async () => ({
  policies: 0 as number,
  plans: 0 as number,
  subscriptions: 0 as number,
  volume: '0' as string,
  paused: false as boolean,
}))

// Policies listing
app.get('/api/policies', async (request, reply) => {
  const owner = (request.query as any).owner
  return { owner, policies: [] as any[] }
})

// Plans listing
app.get('/api/plans', async (request, reply) => {
  const merchant = (request.query as any).merchant
  return { merchant, plans: [] as any[] }
})

// Subscriptions listing
app.get('/api/subscriptions', async (request, reply) => {
  const subscriber = (request.query as any).subscriber
  return { subscriber, subscriptions: [] as any[] }
})

// Register relayer plugin: POST /api/relay
app.register(relayer)

// Register faucet plugin: POST /api/faucet
app.register(faucet)

app.listen({ port: Number(process.env.PORT || 3000), host: '0.0.0.0' }).then(() => {
  console.log('Guardrail server listening on', app.server.address)
})