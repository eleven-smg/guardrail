import Fastify from 'fastify'

const app = Fastify({ logger: false })

// Health check
app.get('/api/health', async () => ({
  status: 'ok',
  timestamp: new Date().toISOString(),
  network: 'testnet',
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

// Faucet endpoint
app.post('/api/faucet', async (request, reply) => {
  const { address } = request.body as { address: string }
  if (!address) {
    return reply.code(400).send({ error: 'address required' })
  }
  const mockHash = 'faucet-' + Date.now().toString(16)
  return { hash: mockHash, status: 'mock_funded', address }
})

// Relay endpoint
app.post('/api/relay', async (request, reply) => {
  const { operation, sponsor, sponsorSecret } = request.body as {
    operation: any
    sponsor: string
    sponsorSecret: string
  }
  if (!operation || !sponsor || !sponsorSecret) {
    return reply.code(400).send({ error: 'operation, sponsor, sponsorSecret required' })
  }
  const mockHash = 'relay-' + Date.now().toString(16)
  return { hash: mockHash, status: 'mock_relayed' }
})

app.listen({ port: Number(process.env.PORT || 3000), host: '0.0.0.0' }).then(() => {
  console.log('Guardrail server listening on', app.server.address)
})