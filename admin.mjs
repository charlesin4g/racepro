import { createAdminProxy } from './backend/admin-proxy.mjs'
import { isIP } from 'node:net'

const host = process.env.PUBLIC_HOST
if (!host || process.env.RACEPRO_TEST_SCHEMA !== undefined)
  throw Error('Expected production configuration')
// TLS terminates at Caddy; validate the browser origin against the public host.
const origins = new Set([`http://${host}`, `https://${host}`])
process.env.PORT = '8787'
await import('./backend/server.mjs')
const lanHost = `${process.env.SERVER_BIND_IP || '192.168.3.42'}:${process.env.WEB_PORT || 8787}`
const lanEnabled = process.env.RACEPRO_AI_IMPORT_PRIVATE_ENABLED === 'true'
const lanClients = (process.env.RACEPRO_AI_IMPORT_LAN_CLIENTS || '').split(',').map(x => x.trim()).filter(Boolean)
if (lanEnabled && (!lanClients.length || lanClients.some(client => !isIP(client))))
  throw Error('LAN AI import requires exact client IPs in RACEPRO_AI_IMPORT_LAN_CLIENTS')

createAdminProxy({
  host,
  lanHost,
  origins,
  publicPort: 8787,
  privatePort: Number(process.env.RACEPRO_AI_IMPORT_PRIVATE_PORT || 8788),
  lanEnabled,
  lanClients,
}).listen(8080, '0.0.0.0')
