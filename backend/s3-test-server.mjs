import { createServer } from 'node:http'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { s3Config } from './s3.mjs'

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
)

export async function startFakeS3(options = {}) {
  const objects = new Map()
  let buckets = new Set(options.buckets || [])
  let failCreate = Boolean(options.failCreate)
  const requests = []
  const server = createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const body = Buffer.concat(chunks)
    requests.push({ method: req.method, url: req.url, headers: req.headers })
    const url = new URL(req.url, 'http://127.0.0.1')
    const part = url.pathname.split('/').filter(Boolean)
    const bucket = part[0]
    const key = part.slice(1).join('/')
    const json = (status, xml) => {
      res.writeHead(status, { 'Content-Type': 'application/xml' })
      res.end(xml)
    }
    if (req.method === 'HEAD' && part.length === 1) {
      res.writeHead(buckets.has(bucket) ? 200 : 404).end()
      return
    }
    if (req.method === 'PUT' && part.length === 1) {
      if (failCreate) return json(403, '<Error><Code>AccessDenied</Code></Error>')
      buckets.add(bucket)
      return json(200, '')
    }
    if (req.method === 'PUT' && part.length > 1) {
      if (!buckets.has(bucket)) return json(404, '<Error><Code>NoSuchBucket</Code></Error>')
      objects.set(key, { body, contentType: req.headers['content-type'] })
      res.writeHead(200, { ETag: '"mock"' }).end()
      return
    }
    if (req.method === 'GET' && part.length > 1) {
      const object = objects.get(key)
      if (!object) return json(404, '<Error><Code>NoSuchKey</Code></Error>')
      res.writeHead(200, { 'Content-Type': object.contentType, 'Content-Length': object.body.length })
      res.end(object.body)
      return
    }
    if (req.method === 'DELETE' && part.length > 1) {
      objects.delete(key)
      res.writeHead(204).end()
      return
    }
    json(405, '<Error><Code>MethodNotAllowed</Code></Error>')
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const endpoint = `http://127.0.0.1:${server.address().port}`
  return {
    endpoint,
    env: {
      RUSTFS_API_URL: endpoint,
      RUSTFS_ACCESS_KEY: 'test-access-key',
      RUSTFS_SECRET_KEY: 'test-secret-key',
    },
    objects,
    requests,
    setBuckets: (values) => { buckets = new Set(values) },
    setFailCreate: (value) => { failCreate = value },
    close: () => new Promise((resolve) => server.close(resolve)),
  }
}

export { TINY_PNG, randomUUID }
