// Isolated drill only. Serve real 503s behind Traefik while readiness stays green.
// The synthetic candidate has no database access and cannot mutate bookings.
const http = require('node:http')
const { Pulse } = require('./apps/api/dist/pulse')
const pulse = new Pulse()
http
  .createServer((req, res) => {
    if (['/api/v2/health', '/api/v2/ready'].includes(req.url)) return res.end('ok')
    pulse.record(503, 1, Date.now())
    res.writeHead(503, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ message: 'Atlas test release' }))
  })
  .listen(3000)
http
  .createServer(async (_, res) => {
    res.setHeader('Content-Type', pulse.registry.contentType)
    res.end(await pulse.registry.metrics())
  })
  .listen(9464)
