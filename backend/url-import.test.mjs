import test from 'node:test'
import assert from 'node:assert/strict'
import { isIP } from 'node:net'
import {
  CANDIDATE_LABELS,
  IMPORT_LIMITS,
  IMPORT_MESSAGES,
  IMPORT_UA,
  UrlImportError,
  createUrlImporter,
  isBlockedAddress,
  isBlockedIpv4,
  isBlockedIpv6,
  isChallengeShell,
  isPathAllowedByRobots,
  normalizeImportUrl,
  parseResultHtml,
} from './url-import.mjs'

const PUBLIC_IP = '93.184.216.34'
const PUBLIC_IP_2 = '93.184.216.35'

function createClock(iso = '2026-12-31T02:00:00.000Z') {
  let current = new Date(iso).getTime()
  return {
    now: () => new Date(current),
    advance(ms) { current += ms },
    set(isoText) { current = new Date(isoText).getTime() },
  }
}

function keyOf(url) {
  return url.origin + url.pathname + url.search
}

function createFakeNet(routes = {}, { addresses = { 'public.example': PUBLIC_IP } } = {}) {
  const calls = []
  const lookupCalls = []
  const lookup = async (hostname) => {
    lookupCalls.push(hostname)
    const entry = addresses[hostname]
    if (entry === undefined) throw Object.assign(new Error('ENOTFOUND ' + hostname), { code: 'ENOTFOUND' })
    if (typeof entry === 'string') return [{ address: entry, family: isIP(entry) || 4 }]
    if (Array.isArray(entry)) return entry
    return [entry]
  }
  const request = async ({ url, address, family, headers, maxBytes, signal }) => {
    const key = keyOf(url)
    calls.push({ key, url: url.toString(), address, family, headers: { ...headers } })
    const handler = routes[key]
    if (handler === undefined) return { status: 404, headers: {}, body: '' }
    if (typeof handler === 'function') return handler({ url, address, family, headers, maxBytes, signal })
    return handler
  }
  return { lookup, request, calls, lookupCalls }
}

function makeImporter(net, clock = createClock(), limits = {}) {
  return createUrlImporter({ lookup: net.lookup, request: net.request, now: clock.now, limits })
}

function htmlPage(title, body) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title></head><body>${body}</body></html>`
}

function htmlResponse(title, body, extraHeaders = {}) {
  return {
    status: 200,
    headers: { 'content-type': 'text/html; charset=utf-8', ...extraHeaders },
    body: htmlPage(title, body),
  }
}

const RESULT_PAGE = htmlPage('2026上海马拉松成绩查询', `
  <h1>2026上海马拉松</h1>
  <table>
    <tr><th>赛事名称</th><td>2026上海马拉松</td></tr>
    <tr><th>比赛日期</th><td>2026年11月15日</td></tr>
    <tr><th>参赛组别</th><td>男子全程马拉松</td></tr>
    <tr><th>参赛号码</th><td>A12345</td></tr>
    <tr><th>枪声成绩</th><td>03:35:12</td></tr>
    <tr><th>净成绩</th><td>03:30:08</td></tr>
    <tr><th>总名次</th><td>125</td></tr>
    <tr><th>性别名次</th><td>98</td></tr>
    <tr><th>组别名次</th><td>12</td></tr>
    <tr><th>总人数</th><td>5000</td></tr>
  </table>`)

async function expectImportError(promise, code, status) {
  let error
  try {
    await promise
  } catch (caught) {
    error = caught
  }
  assert.ok(error, `expected ${code}`)
  assert.equal(error.code, code)
  assert.equal(error.status, status)
  assert.equal(error.exposeCode, true)
  return error
}

test('URL 校验：仅 http/https、无凭据、仅 80/443 端口、长度 ≤500 且去 fragment', () => {
  assert.equal(normalizeImportUrl(' HTTPS://Example.com/a?b=1#frag ').toString(), 'https://example.com/a?b=1')
  assert.equal(normalizeImportUrl('http://example.com:80/x').toString(), 'http://example.com/x')
  assert.equal(normalizeImportUrl('https://example.com:443/x').toString(), 'https://example.com/x')
  assert.equal(normalizeImportUrl('http://example.com:443/x').toString(), 'http://example.com:443/x')
  const base = 'https://example.com/'
  const exact = base + 'a'.repeat(500 - base.length)
  assert.equal(normalizeImportUrl(exact).toString().length, 500)

  for (const [value, label] of [
    ['http://example.com:8080/x', 'port 8080'],
    ['https://example.com:8443/x', 'port 8443'],
    ['http://user:pass@example.com/x', 'credentials'],
    ['http://user@example.com/x', 'username'],
    ['ftp://example.com/x', 'ftp'],
    ['file:///etc/passwd', 'file'],
    ['javascript:alert(1)', 'javascript'],
    ['http:///missing-host', 'missing host'],
    ['', 'empty'],
    ['   ', 'blank'],
    ['not a url', 'garbage'],
    [base + 'a'.repeat(501 - base.length), 'too long'],
    [null, 'null'],
    [123, 'number'],
    ['/relative/path', 'relative'],
  ]) {
    assert.throws(
      () => normalizeImportUrl(value),
      (error) => {
        assert.equal(error.code, 'invalid_url', label)
        assert.equal(error.status, 422, label)
        assert.equal(error.exposeCode, true, label)
        assert.match(error.message, /^该来源/)
        assert.match(error.message, /手动填写/)
        return true
      },
      label,
    )
  }
})

test('SSRF IP 分类：过滤私网、环回、链路本地、保留、组播与 IPv4 映射 IPv6', () => {
  for (const address of [
    '0.0.0.0', '0.1.2.3', '10.0.0.1', '10.255.255.255', '100.64.0.1', '100.127.255.255',
    '127.0.0.1', '127.8.8.8', '169.254.0.1', '172.16.0.1', '172.31.255.255',
    '192.0.0.1', '192.0.2.1', '192.88.99.1', '192.168.0.1', '198.18.0.1', '198.19.255.255',
    '198.51.100.1', '203.0.113.1', '224.0.0.1', '239.255.255.255', '240.0.0.1', '255.255.255.255',
  ]) {
    assert.equal(isBlockedIpv4(address), true, address)
    assert.equal(isBlockedAddress(address), true, address)
  }
  for (const address of ['1.1.1.1', '8.8.8.8', '93.184.216.34', '100.128.0.1', '172.32.0.1', '192.169.0.1']) {
    assert.equal(isBlockedIpv4(address), false, address)
    assert.equal(isBlockedAddress(address), false, address)
  }
  for (const address of [
    '::', '::1', 'fc00::1', 'fd12:3456::1', 'fe80::1', 'febf::1', 'ff02::1',
    'fec0::1', 'feff:ffff::1', '100::1', '2001:10::1', '2001:1f::1',
    '2001:20::1', '2001:2f::1', '64:ff9b:1::1',
    '2001:db8::1', '::ffff:10.0.0.1', '::ffff:127.0.0.1', '::ffff:169.254.1.1',
    '::ffff:7f00:1', '::ffff:0:127.0.0.1', '64:ff9b::10.0.0.1', '64:ff9b::127.0.0.1',
    '2002:7f00:1::', '2002:0a00:1::',
  ]) {
    assert.equal(isBlockedAddress(address), true, address)
  }
  for (const address of ['2606:4700:4700::1111', '2001:4860:4860::8888', '::ffff:8.8.8.8', '64:ff9b::8.8.8.8', '2002:0808:0808::']) {
    assert.equal(isBlockedAddress(address), false, address)
  }
  assert.equal(isBlockedIpv6('not-an-ip'), true)
  assert.equal(isBlockedAddress('not-an-ip'), true)
})

test('私网/环回目标直接拒绝且不发起任何请求（含 DNS 多地址任一命中）', async () => {
  for (const [url, netOptions, expectedCode] of [
    ['http://127.0.0.1/result', {}, 'blocked_target'],
    ['http://[::1]/result', {}, 'blocked_target'],
    ['http://10.1.2.3/result', {}, 'blocked_target'],
    ['http://169.254.169.254/latest/meta-data', {}, 'blocked_target'],
    ['http://public.example/result', { addresses: { 'public.example': '10.0.0.5' } }, 'blocked_target'],
    ['http://public.example/result', { addresses: { 'public.example': [{ address: PUBLIC_IP, family: 4 }, { address: '192.168.1.10', family: 4 }] } }, 'blocked_target'],
    ['http://public.example/result', { addresses: { 'public.example': [{ address: PUBLIC_IP, family: 4 }, { address: '::1', family: 6 }] } }, 'blocked_target'],
    ['http://missing.example/result', { addresses: {} }, 'fetch_failed'],
    ['http://empty.example/result', { addresses: { 'empty.example': [] } }, 'fetch_failed'],
  ]) {
    const net = createFakeNet({}, netOptions)
    const importer = makeImporter(net)
    const error = await expectImportError(importer.importUrl({ userId: 'u1', url }), expectedCode, expectedCode === 'fetch_failed' ? 502 : 422)
    assert.equal(net.calls.length, 0, `no request for ${url}`)
    assert.match(error.message, /^该来源/)
  }
})

test('受控抓取：先取 robots.txt，DNS 结果钉住用于连接，UA/Accept 固定，成功返回候选', async () => {
  const net = createFakeNet({
    'https://public.example/robots.txt': { status: 404, headers: {}, body: '' },
    'https://public.example/result': { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' }, body: RESULT_PAGE },
  })
  const importer = makeImporter(net)
  const result = await importer.importUrl({ userId: 'u1', url: 'https://public.example/result#frag' })
  assert.deepEqual(Object.keys(result).sort(), ['candidates', 'host', 'ok', 'parsed', 'sourceUrl'])
  assert.equal(result.ok, true)
  assert.equal(result.parsed, true)
  assert.equal(result.sourceUrl, 'https://public.example/result')
  assert.equal(result.host, 'public.example')
  const byField = Object.fromEntries(result.candidates.map((item) => [item.field, item.value]))
  assert.equal(byField.raceName, '2026上海马拉松')
  assert.equal(byField.eventDate, '2026-11-15')
  assert.equal(byField.groupName, '男子全程马拉松')
  assert.equal(byField.bibNo, 'A12345')
  assert.equal(byField.gunTime, '03:35:12')
  assert.equal(byField.netTime, '03:30:08')
  assert.equal(byField.rankOverall, 125)
  assert.equal(byField.rankGender, 98)
  assert.equal(byField.rankGroup, 12)
  assert.equal(byField.totalOverall, 5000)
  for (const item of result.candidates) {
    assert.deepEqual(Object.keys(item).sort(), ['field', 'label', 'value'])
    assert.equal(item.label, CANDIDATE_LABELS[item.field])
  }

  // 顺序：先 robots.txt，后目标页；目标连接使用已校验 IP。
  assert.deepEqual(net.calls.map((call) => call.key), [
    'https://public.example/robots.txt',
    'https://public.example/result',
  ])
  const robotsCall = net.calls[0]
  const pageCall = net.calls[1]
  assert.equal(robotsCall.address, PUBLIC_IP)
  assert.equal(pageCall.address, PUBLIC_IP)
  assert.equal(pageCall.family, 4)
  assert.equal(pageCall.headers['User-Agent'], IMPORT_UA)
  assert.equal(pageCall.headers.Accept, 'text/html,application/xhtml+xml')
  assert.match(IMPORT_UA, /^RacePro-ResultImport\/1\.0 /)
  assert.equal(robotsCall.headers['User-Agent'], IMPORT_UA)
  assert.deepEqual(net.lookupCalls, ['public.example'])
})

test('www 前缀在 host 中去除；源 URL 保留原文（仅 trim 与去 fragment）', async () => {
  const net = createFakeNet(
    {
      'https://www.public.example/robots.txt': { status: 404, headers: {}, body: '' },
      'https://www.public.example/r': htmlResponse('2026厦门马拉松', '<div>净成绩：03:10:00</div>'),
    },
    { addresses: { 'www.public.example': PUBLIC_IP } },
  )
  const result = await makeImporter(net).importUrl({ userId: 'u1', url: 'https://www.public.example/r' })
  assert.equal(result.host, 'public.example')
  assert.equal(result.sourceUrl, 'https://www.public.example/r')
})

test('robots.txt 规则：Disallow 不抓目标页；允许/404 放行；5xx/401/403/429/超时保守拒绝并缓存', async () => {
  // Disallow：只请求 robots.txt，不请求目标页。
  {
    const net = createFakeNet({
      'https://public.example/robots.txt': {
        status: 200,
        headers: { 'content-type': 'text/plain' },
        body: 'User-agent: *\nDisallow: /private\n',
      },
      'https://public.example/private/result': htmlResponse('2026上海马拉松', '<div>净成绩：03:30:08</div>'),
      'https://public.example/public': htmlResponse('2026上海马拉松', '<div>净成绩：03:30:08</div>'),
    })
    const importer = makeImporter(net)
    const error = await expectImportError(importer.importUrl({ userId: 'u1', url: 'https://public.example/private/result' }), 'robots_disallowed', 422)
    assert.match(error.message, /^该来源/)
    assert.match(error.message, /手动填写/)
    assert.deepEqual(net.calls.map((call) => call.key), ['https://public.example/robots.txt'])
    // 同一 origin 的 robots 结果被缓存，后续允许路径不再重复抓 robots.txt。
    const allowed = await importer.importUrl({ userId: 'u2', url: 'https://public.example/public' })
    assert.equal(allowed.ok, true)
    assert.deepEqual(net.calls.map((call) => call.key), [
      'https://public.example/robots.txt',
      'https://public.example/public',
    ])
  }

  // 针对具体 UA（RacePro-ResultImport / RacePro）的组优先于 * 组。
  {
    const robots = [
      'User-agent: *',
      'Disallow: /',
      '',
      'User-agent: RacePro',
      'Disallow: /results',
      '',
    ].join('\n')
    const net = createFakeNet({
      'https://public.example/robots.txt': { status: 200, headers: { 'content-type': 'text/plain' }, body: robots },
      'https://public.example/home': htmlResponse('2026苏州马拉松', '<div>净成绩：04:00:00</div>'),
      'https://public.example/results/1': htmlResponse('2026苏州马拉松', '<div>净成绩：04:00:00</div>'),
    })
    const importer = makeImporter(net)
    const allowed = await importer.importUrl({ userId: 'u1', url: 'https://public.example/home' })
    assert.equal(allowed.ok, true)
    const denied = await expectImportError(importer.importUrl({ userId: 'u1', url: 'https://public.example/results/1' }), 'robots_disallowed', 422)
    assert.match(denied.message, /^该来源/)
  }

  // 404/410/其他 4xx 放行。
  for (const status of [404, 410, 400]) {
    const net = createFakeNet({
      'https://public.example/robots.txt': { status, headers: {}, body: '' },
      'https://public.example/r': htmlResponse('2026无锡马拉松', '<div>净成绩：03:20:00</div>'),
    })
    const result = await makeImporter(net).importUrl({ userId: 'u1', url: 'https://public.example/r' })
    assert.equal(result.ok, true, `robots status ${status}`)
  }

  // 5xx / 401 / 403 / 429 保守拒绝；deny 结果缓存，后续不重复抓 robots.txt。
  for (const status of [500, 502, 401, 403, 429]) {
    const net = createFakeNet({
      'https://public.example/robots.txt': { status, headers: {}, body: '' },
      'https://public.example/r': htmlResponse('2026无锡马拉松', '<div>净成绩：03:20:00</div>'),
    })
    const importer = makeImporter(net)
    await expectImportError(importer.importUrl({ userId: 'u1', url: 'https://public.example/r' }), 'robots_disallowed', 422)
    assert.deepEqual(net.calls.map((call) => call.key), ['https://public.example/robots.txt'])
    await expectImportError(importer.importUrl({ userId: 'u2', url: 'https://public.example/r' }), 'robots_disallowed', 422)
    assert.deepEqual(net.calls.map((call) => call.key), ['https://public.example/robots.txt'], `robots ${status} cached`)
  }

  // robots 响应超限（>512KB）→ 保守拒绝。
  {
    const net = createFakeNet({
      'https://public.example/robots.txt': { status: 200, headers: {}, body: 'a'.repeat(512 * 1024 + 1) },
      'https://public.example/r': htmlResponse('2026无锡马拉松', '<div>净成绩：03:20:00</div>'),
    })
    await expectImportError(makeImporter(net).importUrl({ userId: 'u1', url: 'https://public.example/r' }), 'robots_disallowed', 422)
    assert.deepEqual(net.calls.map((call) => call.key), ['https://public.example/robots.txt'])
  }

  // robots 请求超时 → 保守拒绝。
  {
    const net = createFakeNet({
      'https://public.example/robots.txt': ({ signal }) => new Promise((_, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason || new Error('aborted')))
      }),
      'https://public.example/r': htmlResponse('2026无锡马拉松', '<div>净成绩：03:20:00</div>'),
    })
    const importer = makeImporter(net, createClock(), { timeoutMs: 80 })
    await expectImportError(importer.importUrl({ userId: 'u1', url: 'https://public.example/r' }), 'robots_disallowed', 422)
    assert.deepEqual(net.calls.map((call) => call.key), ['https://public.example/robots.txt'])
  }
})

test('robots.txt 缓存 24h/源，过期后重新抓取；robots 重定向按受控请求跟随', async () => {
  let robotsVersion = 'Disallow: /blocked\n'
  const net = createFakeNet({
    'https://public.example/robots.txt': () => ({
      status: 200,
      headers: { 'content-type': 'text/plain' },
      body: `User-agent: *\n${robotsVersion}`,
    }),
    'https://public.example/blocked': htmlResponse('2026南京马拉松', '<div>净成绩：03:20:00</div>'),
    'https://public.example/ok-1': htmlResponse('2026南京马拉松', '<div>净成绩：03:20:00</div>'),
    'https://public.example/ok-2': htmlResponse('2026南京马拉松', '<div>净成绩：03:20:00</div>'),
    'https://public.example/ok-3': htmlResponse('2026南京马拉松', '<div>净成绩：03:20:00</div>'),
    'https://public.example/ok-4': htmlResponse('2026南京马拉松', '<div>净成绩：03:20:00</div>'),
  })
  const clock = createClock()
  const importer = makeImporter(net, clock)
  const robotsCalls = () => net.calls.filter((call) => call.key.endsWith('/robots.txt')).length

  await expectImportError(importer.importUrl({ userId: 'u1', url: 'https://public.example/blocked' }), 'robots_disallowed', 422)
  assert.equal(robotsCalls(), 1)
  // 修改 robots 后仍用缓存中的旧规则（24h 内不重新抓取）。
  robotsVersion = 'Disallow: /ok-2\n'
  clock.advance(23 * 60 * 60 * 1000)
  const first = await importer.importUrl({ userId: 'u1', url: 'https://public.example/ok-1' })
  assert.equal(first.ok, true)
  assert.equal(robotsCalls(), 1, 'robots cached within 24h')
  clock.advance(30 * 60 * 1000)
  const stillCached = await importer.importUrl({ userId: 'u1', url: 'https://public.example/ok-2' })
  assert.equal(stillCached.ok, true, 'old cached rules still applied within 24h')
  assert.equal(robotsCalls(), 1)
  // 超过 24h 后重新抓取，读到新的 Disallow 规则。
  robotsVersion = 'Disallow: /ok-3\n'
  clock.advance(31 * 60 * 1000 + 1000)
  await expectImportError(importer.importUrl({ userId: 'u1', url: 'https://public.example/ok-3' }), 'robots_disallowed', 422)
  assert.equal(robotsCalls(), 2, 'robots refetched after 24h')
  // 再次过期后读到 Allow → 重新放行。
  robotsVersion = 'Allow: /\n'
  clock.advance(24 * 60 * 60 * 1000 + 1000)
  const second = await importer.importUrl({ userId: 'u1', url: 'https://public.example/ok-4' })
  assert.equal(second.ok, true)
  assert.equal(robotsCalls(), 3)

  // robots.txt 301 重定向：跟随并重新校验目标，然后按重定向后的内容判断。
  const redirectNet = createFakeNet({
    'https://public.example/robots.txt': { status: 301, headers: { location: '/robots-real.txt' }, body: '' },
    'https://public.example/robots-real.txt': {
      status: 200,
      headers: { 'content-type': 'text/plain' },
      body: 'User-agent: *\nDisallow: /secret\n',
    },
    'https://public.example/secret': htmlResponse('2026常州马拉松', '<div>净成绩：03:20:00</div>'),
    'https://public.example/visible': htmlResponse('2026常州马拉松', '<div>净成绩：03:20:00</div>'),
  })
  const redirectImporter = makeImporter(redirectNet)
  await expectImportError(redirectImporter.importUrl({ userId: 'u1', url: 'https://public.example/secret' }), 'robots_disallowed', 422)
  assert.deepEqual(redirectNet.calls.map((call) => call.key), [
    'https://public.example/robots.txt',
    'https://public.example/robots-real.txt',
  ])
  const visible = await redirectImporter.importUrl({ userId: 'u1', url: 'https://public.example/visible' })
  assert.equal(visible.ok, true)
})

test('robots 规则匹配：最长前缀优先、平局 Allow 优先、支持 * 与 $ 通配', () => {
  assert.equal(isPathAllowedByRobots('User-agent: *\nDisallow: /private\n', '/private/x'), false)
  assert.equal(isPathAllowedByRobots('User-agent: *\nDisallow: /private\n', '/public'), true)
  assert.equal(isPathAllowedByRobots('User-agent: *\nDisallow: /a\nAllow: /a/b\n', '/a/b/c'), true)
  assert.equal(isPathAllowedByRobots('User-agent: *\nDisallow: /a\nAllow: /a/b\n', '/a/x'), false)
  assert.equal(isPathAllowedByRobots('User-agent: *\nDisallow: /x\nAllow: /x\n', '/x/y'), true)
  assert.equal(isPathAllowedByRobots('User-agent: *\nDisallow: /*.pdf$\n', '/files/a.pdf'), false)
  assert.equal(isPathAllowedByRobots('User-agent: *\nDisallow: /*.pdf$\n', '/files/a.pdf/view'), true)
  assert.equal(isPathAllowedByRobots('User-agent: *\nDisallow:\n', '/anything'), true)
  assert.equal(isPathAllowedByRobots('', '/anything'), true)
  assert.equal(
    isPathAllowedByRobots('User-agent: *\nDisallow: /\n\nUser-agent: RacePro-ResultImport\nDisallow: /results\n', '/public'),
    true,
  )
  assert.equal(
    isPathAllowedByRobots('User-agent: *\nDisallow: /\n\nUser-agent: RacePro-ResultImport\nDisallow: /results\n', '/results/1'),
    false,
  )
  assert.equal(
    isPathAllowedByRobots('User-agent: *\nDisallow: /\n\nUser-agent: RacePro\nDisallow: /r\n', '/r/1'),
    false,
  )
  assert.equal(
    isPathAllowedByRobots('User-agent: Googlebot\nUser-agent: RacePro-ResultImport\nDisallow: /secret\n', '/secret/x'),
    false,
  )
  assert.equal(
    isPathAllowedByRobots('# comment\r\nUser-agent: *\r\nDisallow: /x # trailing\r\n', '/x/1'),
    false,
  )
})

test('robots 通配匹配线性且限制模式复杂度，避免回溯卡死', () => {
  const pattern = '/' + '*a'.repeat(8) + 'b'
  const started = performance.now()
  assert.equal(isPathAllowedByRobots(`User-agent: *\nDisallow: ${pattern}\n`, '/' + 'a'.repeat(60)), true)
  assert.equal(isPathAllowedByRobots(`User-agent: *\nDisallow: ${pattern}\n`, '/' + 'a'.repeat(8) + 'b'), false)
  assert.ok(performance.now() - started < 500)

  // 连续 * 合并后按普通通配处理；多段 * 按顺序匹配，$ 锚定结尾。
  assert.equal(isPathAllowedByRobots('User-agent: *\nDisallow: /a***b\n', '/axxxb'), false)
  assert.equal(isPathAllowedByRobots('User-agent: *\nDisallow: /a***b\n', '/ab'), false)
  assert.equal(isPathAllowedByRobots('User-agent: *\nDisallow: /a*b*c$\n', '/a/x/b/y/c'), false)
  assert.equal(isPathAllowedByRobots('User-agent: *\nDisallow: /a*b*c$\n', '/a/x/b/y/c/d'), true)
  assert.equal(isPathAllowedByRobots('User-agent: *\nDisallow: /a*b*c\n', '/a/x/b/y/c/d'), false)
  assert.equal(isPathAllowedByRobots('User-agent: *\nDisallow: *\n', '/anything'), false)

  // 超过通配符数量/模式长度上限的规则无法安全评估，保守按禁止访问处理（fail closed）。
  assert.equal(isPathAllowedByRobots(`User-agent: *\nDisallow: /${'*a'.repeat(17)}\n`, '/public'), false)
  assert.equal(isPathAllowedByRobots(`User-agent: *\nAllow: /${'a'.repeat(520)}\n`, '/public'), false)
})

test('重定向：最多 2 跳且每跳重新校验；第 3 跳、内网目标、非法端口均拒绝', async () => {
  // 2 跳成功（含跨域名重新解析）。
  {
    const net = createFakeNet(
      {
        'https://public.example/robots.txt': { status: 404, headers: {}, body: '' },
        'https://public.example/start': { status: 302, headers: { location: 'https://public.example/hop1' }, body: '' },
        'https://public.example/hop1': { status: 301, headers: { location: 'https://cdn.example/final' }, body: '' },
        'https://cdn.example/robots.txt': { status: 404, headers: {}, body: '' },
        'https://cdn.example/final': htmlResponse('2026合肥马拉松', '<div>净成绩：03:55:00</div>'),
      },
      { addresses: { 'public.example': PUBLIC_IP, 'cdn.example': PUBLIC_IP_2 } },
    )
    const result = await makeImporter(net).importUrl({ userId: 'u1', url: 'https://public.example/start' })
    assert.equal(result.ok, true)
    assert.equal(result.sourceUrl, 'https://public.example/start')
    assert.equal(result.host, 'public.example')
    assert.equal(result.candidates.find((c) => c.field === 'netTime').value, '03:55:00')
    const finalCall = net.calls.at(-1)
    assert.equal(finalCall.key, 'https://cdn.example/final')
    assert.equal(finalCall.address, PUBLIC_IP_2)
    assert.deepEqual(net.lookupCalls, ['public.example', 'public.example', 'cdn.example'])
  }

  // 第 3 跳（累计 3 个重定向）拒绝，不请求第 4 个地址。
  {
    const net = createFakeNet({
      'https://public.example/robots.txt': { status: 404, headers: {}, body: '' },
      'https://public.example/r1': { status: 302, headers: { location: '/r2' }, body: '' },
      'https://public.example/r2': { status: 302, headers: { location: '/r3' }, body: '' },
      'https://public.example/r3': { status: 302, headers: { location: '/r4' }, body: '' },
      'https://public.example/r4': htmlResponse('2026合肥马拉松', '<div>净成绩：03:55:00</div>'),
    })
    const importer = makeImporter(net)
    const error = await expectImportError(importer.importUrl({ userId: 'u1', url: 'https://public.example/r1' }), 'too_many_redirects', 422)
    assert.match(error.message, /^该来源/)
    assert.deepEqual(net.calls.map((call) => call.key), [
      'https://public.example/robots.txt',
      'https://public.example/r1',
      'https://public.example/r2',
      'https://public.example/r3',
    ])
  }

  // 重定向到内网地址 → 每跳校验并拒绝，不请求内网地址。
  {
    const net = createFakeNet({
      'https://public.example/robots.txt': { status: 404, headers: {}, body: '' },
      'https://public.example/start': { status: 302, headers: { location: 'http://127.0.0.1/admin' }, body: '' },
    })
    await expectImportError(makeImporter(net).importUrl({ userId: 'u1', url: 'https://public.example/start' }), 'blocked_target', 422)
    assert.deepEqual(net.calls.map((call) => call.key), [
      'https://public.example/robots.txt',
      'https://public.example/start',
    ])
  }

  // 重定向到非 80/443 端口 → invalid_url。
  {
    const net = createFakeNet({
      'https://public.example/robots.txt': { status: 404, headers: {}, body: '' },
      'https://public.example/start': { status: 302, headers: { location: 'http://public.example:8080/x' }, body: '' },
    })
    await expectImportError(makeImporter(net).importUrl({ userId: 'u1', url: 'https://public.example/start' }), 'invalid_url', 422)
  }

  // 重定向到被 robots 禁止的路径 → robots_disallowed。
  {
    const net = createFakeNet({
      'https://public.example/robots.txt': { status: 200, headers: {}, body: 'User-agent: *\nDisallow: /blocked\n' },
      'https://public.example/start': { status: 302, headers: { location: '/blocked/x' }, body: '' },
      'https://public.example/blocked/x': htmlResponse('2026合肥马拉松', '<div>净成绩：03:55:00</div>'),
    })
    await expectImportError(makeImporter(net).importUrl({ userId: 'u1', url: 'https://public.example/start' }), 'robots_disallowed', 422)
    assert.deepEqual(net.calls.map((call) => call.key), [
      'https://public.example/robots.txt',
      'https://public.example/start',
    ])
  }

  // 重定向缺少 Location → 上游异常 502。
  {
    const net = createFakeNet({
      'https://public.example/robots.txt': { status: 404, headers: {}, body: '' },
      'https://public.example/start': { status: 302, headers: {}, body: '' },
    })
    await expectImportError(makeImporter(net).importUrl({ userId: 'u1', url: 'https://public.example/start' }), 'fetch_failed', 502)
  }
})

test('响应大小与超时：超过 1MB 拒绝、总超时 8s 默认且可注入', async () => {
  assert.equal(IMPORT_LIMITS.timeoutMs, 8000)
  assert.ok(IMPORT_LIMITS.timeoutMs >= 5000 && IMPORT_LIMITS.timeoutMs <= 10000)
  assert.equal(createUrlImporter().limits.timeoutMs, 8000)
  assert.equal(createUrlImporter({ limits: { timeoutMs: 6000 } }).limits.timeoutMs, 6000)

  // 200 响应超过 1MB → response_too_large（不进入解析）。
  {
    const net = createFakeNet({
      'https://public.example/robots.txt': { status: 404, headers: {}, body: '' },
      'https://public.example/big': {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
        body: htmlPage('2026大马拉松', '<div>净成绩：03:00:00</div>') + 'x'.repeat(1024 * 1024),
      },
    })
    const error = await expectImportError(makeImporter(net).importUrl({ userId: 'u1', url: 'https://public.example/big' }), 'response_too_large', 422)
    assert.match(error.message, /^该来源/)
  }

  // 目标页挂起超过总超时 → 504 timeout。
  {
    const net = createFakeNet({
      'https://public.example/robots.txt': { status: 404, headers: {}, body: '' },
      'https://public.example/slow': ({ signal }) => new Promise((_, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason || new Error('aborted')))
      }),
    })
    const importer = makeImporter(net, createClock(), { timeoutMs: 80 })
    const error = await expectImportError(importer.importUrl({ userId: 'u1', url: 'https://public.example/slow' }), 'timeout', 504)
    assert.match(error.message, /^该来源/)
  }

  // 网络错误（非超时）→ 502 fetch_failed。
  {
    const net = createFakeNet({
      'https://public.example/robots.txt': { status: 404, headers: {}, body: '' },
      'https://public.example/error': () => { throw Object.assign(new Error('ECONNRESET'), { code: 'ECONNRESET' }) },
    })
    await expectImportError(makeImporter(net).importUrl({ userId: 'u1', url: 'https://public.example/error' }), 'fetch_failed', 502)
  }
})

test('目标页状态与 Content-Type：401/403/407/429/503 为 access_blocked，其他错误为 fetch_failed，仅 HTML 可解析', async () => {
  for (const status of [401, 403, 407, 429, 503]) {
    const net = createFakeNet({
      'https://public.example/robots.txt': { status: 404, headers: {}, body: '' },
      'https://public.example/r': { status, headers: { 'content-type': 'text/html' }, body: '<html><body>login required</body></html>' },
    })
    const importer = makeImporter(net)
    const error = await expectImportError(importer.importUrl({ userId: 'u1', url: 'https://public.example/r' }), 'access_blocked', 422)
    assert.match(error.message, /^该来源/)
    // 拒绝类错误不缓存：再次请求仍访问上游（不命中 24h 缓存）。
    const before = net.calls.length
    await expectImportError(importer.importUrl({ userId: 'u2', url: 'https://public.example/r' }), 'access_blocked', 422)
    assert.equal(net.calls.length, before + 1)
  }

  for (const status of [500, 502, 404, 410]) {
    const net = createFakeNet({
      'https://public.example/robots.txt': { status: 404, headers: {}, body: '' },
      'https://public.example/r': { status, headers: { 'content-type': 'text/html' }, body: '<html><body>error</body></html>' },
    })
    await expectImportError(makeImporter(net).importUrl({ userId: 'u1', url: 'https://public.example/r' }), 'fetch_failed', 502)
  }

  for (const contentType of ['application/json', 'text/plain', 'text/htmlx', 'image/png', '']) {
    const headers = contentType ? { 'content-type': contentType } : {}
    const net = createFakeNet({
      'https://public.example/robots.txt': { status: 404, headers: {}, body: '' },
      'https://public.example/r': { status: 200, headers, body: htmlPage('2026上海马拉松', '<div>净成绩：03:30:08</div>') },
    })
    const error = await expectImportError(makeImporter(net).importUrl({ userId: 'u1', url: 'https://public.example/r' }), 'unsupported_content', 422)
    assert.match(error.message, /^该来源/)
  }

  for (const contentType of ['text/html', 'text/html; charset=utf-8', 'TEXT/HTML;charset=UTF-8', 'application/xhtml+xml']) {
    const net = createFakeNet({
      'https://public.example/robots.txt': { status: 404, headers: {}, body: '' },
      'https://public.example/r': { status: 200, headers: { 'content-type': contentType }, body: htmlPage('2026上海马拉松', '<div>净成绩：03:30:08</div>') },
    })
    const result = await makeImporter(net).importUrl({ userId: 'u1', url: 'https://public.example/r' })
    assert.equal(result.ok, true, contentType)
  }
})

test('JS 挑战/空壳页 → access_blocked 且不缓存；空结果页 → parse_failed 200 并缓存', async () => {
  for (const body of [
    '<html><head><title>Just a moment...</title></head><body><noscript>Please enable JavaScript and cookies to continue</noscript><script>window._cf_chl_opt={}</script></body></html>',
    '<html><body><script>challenge</script></body></html>',
    '<html><body><div id="app"></div><script src="/app.js"></script></body></html>',
    '<html><body>请完成安全验证后继续访问</body></html>',
  ]) {
    const net = createFakeNet({
      'https://public.example/robots.txt': { status: 404, headers: {}, body: '' },
      'https://public.example/r': { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' }, body },
    })
    const importer = makeImporter(net)
    const error = await expectImportError(importer.importUrl({ userId: 'u1', url: 'https://public.example/r' }), 'access_blocked', 422)
    assert.match(error.message, /^该来源/)
    const before = net.calls.length
    await expectImportError(importer.importUrl({ userId: 'u2', url: 'https://public.example/r' }), 'access_blocked', 422)
    assert.equal(net.calls.length, before + 1, 'challenge page not cached')
  }

  const net = createFakeNet({
    'https://public.example/robots.txt': { status: 404, headers: {}, body: '' },
    'https://public.example/empty': { status: 200, headers: { 'content-type': 'text/html' }, body: '<html><body><p>暂无成绩数据</p></body></html>' },
  })
  const importer = makeImporter(net)
  const failed = await importer.importUrl({ userId: 'u1', url: 'https://public.example/empty' })
  assert.deepEqual(failed, {
    ok: false,
    parsed: false,
    code: 'parse_failed',
    error: '该来源暂不支持自动识别，请手动填写并附来源链接',
    sourceUrl: 'https://public.example/empty',
    host: 'public.example',
    candidates: [],
  })
  assert.equal(IMPORT_MESSAGES.parse_failed, failed.error)
  const callsAfterFirst = net.calls.length
  const cached = await importer.importUrl({ userId: 'u1', url: 'https://public.example/empty#again' })
  assert.deepEqual(cached, failed)
  assert.equal(net.calls.length, callsAfterFirst, 'parse_failed cached')
})

test('候选缓存 24h：同 URL（去 fragment）命中不耗频次也不受限频拒绝，过期后重新抓取', async () => {
  const clock = createClock()
  const net = createFakeNet({
    'https://public.example/robots.txt': { status: 404, headers: {}, body: '' },
    'https://public.example/a': htmlResponse('2026上海马拉松', '<div>净成绩：03:30:08</div>'),
    'https://public.example/b': htmlResponse('2026上海马拉松', '<div>净成绩：03:31:08</div>'),
  })
  const importer = makeImporter(net, clock, { dailyLimit: 1 })
  const first = await importer.importUrl({ userId: 'u1', url: 'https://public.example/a#x' })
  assert.equal(first.ok, true)
  const callsAfterFirst = net.calls.length
  // 缓存命中：即使已达每日上限且带相同 raceId，也直接返回缓存，不计限频。
  const hit = await importer.importUrl({ userId: 'u1', url: 'https://public.example/a#y', raceId: 'race-1' })
  assert.deepEqual(hit, first)
  assert.equal(net.calls.length, callsAfterFirst)
  // 缓存返回副本，修改不影响后续命中。
  hit.candidates.length = 0
  const hitAgain = await importer.importUrl({ userId: 'u1', url: 'https://public.example/a' })
  assert.ok(hitAgain.candidates.length > 0)
  // 其他 URL 仍受限频拒绝（每日 1 次已被首次消耗）。
  const limited = await expectImportError(importer.importUrl({ userId: 'u1', url: 'https://public.example/b' }), 'rate_limited', 429)
  assert.equal(limited.message, '操作过于频繁，请稍后再试')
  assert.equal(limited.retryAfterSeconds, 14 * 60 * 60)

  // 24h 后缓存过期，重新抓取（此时已是次日，每日限频重置）。
  clock.advance(24 * 60 * 60 * 1000 + 1000)
  const refetched = await importer.importUrl({ userId: 'u1', url: 'https://public.example/a' })
  assert.equal(refetched.ok, true)
  assert.ok(net.calls.length > callsAfterFirst)
})

test('限频：单用户单 raceId 每 10 分钟 1 次；不同 raceId/不同用户互不影响；返回 retryAfterSeconds', async () => {
  const clock = createClock('2026-12-31T02:00:00.000Z')
  const net = createFakeNet({
    'https://public.example/robots.txt': { status: 404, headers: {}, body: '' },
    'https://public.example/1': htmlResponse('2026上海马拉松', '<div>净成绩：03:30:08</div>'),
    'https://public.example/2': htmlResponse('2026上海马拉松', '<div>净成绩：03:31:08</div>'),
    'https://public.example/3': htmlResponse('2026上海马拉松', '<div>净成绩：03:32:08</div>'),
  })
  const importer = makeImporter(net, clock)
  const first = await importer.importUrl({ userId: 'u1', url: 'https://public.example/1', raceId: 'race-A' })
  assert.equal(first.ok, true)

  clock.advance(60 * 1000)
  const limited = await expectImportError(importer.importUrl({ userId: 'u1', url: 'https://public.example/2', raceId: ' race-A ' }), 'rate_limited', 429)
  assert.equal(limited.message, '操作过于频繁，请稍后再试')
  assert.equal(limited.retryAfterSeconds, 540)
  assert.ok(Number.isInteger(limited.retryAfterSeconds))

  // 不同 raceId、无 raceId、不同用户不受该 raceId 限制。
  assert.equal((await importer.importUrl({ userId: 'u1', url: 'https://public.example/2', raceId: 'race-B' })).ok, true)
  assert.equal((await importer.importUrl({ userId: 'u1', url: 'https://public.example/3' })).ok, true)
  assert.equal((await importer.importUrl({ userId: 'u2', url: 'https://public.example/2', raceId: 'race-A' })).ok, true)

  // 10 分钟后 race-A 恢复。
  clock.advance(9 * 60 * 1000)
  const allowed = await importer.importUrl({ userId: 'u1', url: 'https://public.example/2', raceId: 'race-A' })
  assert.equal(allowed.ok, true)
})

test('每日限频：自然日按 Asia/Shanghai，单用户 ≤10 次，超限返回到次日零点的秒数', async () => {
  // 动态路由：每个路径都返回同一简单成绩页。
  const makeRoutes = () => {
    const routes = { 'https://public.example/robots.txt': { status: 404, headers: {}, body: '' } }
    for (let i = 1; i <= 12; i += 1) {
      routes[`https://public.example/p${i}`] = htmlResponse('2026上海马拉松', '<div>净成绩：03:30:08</div>')
    }
    return routes
  }
  const clock = createClock('2026-12-31T15:59:30.000Z') // 上海 2026-12-31 23:59:30
  const dailyNet = createFakeNet(makeRoutes())
  const importer = makeImporter(dailyNet, clock)
  for (let i = 1; i <= 10; i += 1) {
    const result = await importer.importUrl({ userId: 'u1', url: `https://public.example/p${i}` })
    assert.equal(result.ok, true, `request ${i}`)
  }
  const limited = await expectImportError(importer.importUrl({ userId: 'u1', url: 'https://public.example/p11' }), 'rate_limited', 429)
  assert.equal(limited.message, '操作过于频繁，请稍后再试')
  assert.equal(limited.retryAfterSeconds, 30)
  // 另一用户不受影响。
  assert.equal((await importer.importUrl({ userId: 'u2', url: 'https://public.example/p12' })).ok, true)

  // 跨过上海零点后额度重置。
  clock.advance(31 * 1000)
  const nextDay = await importer.importUrl({ userId: 'u1', url: 'https://public.example/p11' })
  assert.equal(nextDay.ok, true)
})

test('隐私：候选与响应不含姓名、证件号、手机号或页面原文', async () => {
  const page = htmlPage('2026上海马拉松成绩查询', `
    <table>
      <tr><th>姓名</th><td>张三</td></tr>
      <tr><th>证件号</th><td>310101199001011234</td></tr>
      <tr><th>手机号</th><td>13800138000</td></tr>
      <tr><th>净成绩</th><td>03:30:08</td></tr>
    </table>
    <p>选手张三（身份证 310101199001011234，手机 13800138000）的成绩已验证。</p>`)
  const net = createFakeNet({
    'https://public.example/robots.txt': { status: 404, headers: {}, body: '' },
    'https://public.example/r': { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' }, body: page },
  })
  const importer = makeImporter(net)
  const result = await importer.importUrl({ userId: 'u1', url: 'https://public.example/r' })
  const serialized = JSON.stringify(result)
  for (const secret of ['张三', '310101199001011234', '13800138000', '选手']) {
    assert.equal(serialized.includes(secret), false, secret)
  }
  const fields = result.candidates.map((candidate) => candidate.field)
  assert.ok(fields.every((field) => field in CANDIDATE_LABELS))
  assert.equal(result.candidates.find((c) => c.field === 'netTime').value, '03:30:08')
})

test('解析：键值表汇总提取全部允许字段；时间/日期归一化；非法值丢弃', () => {
  const candidates = parseResultHtml(RESULT_PAGE, { url: 'https://example.com/r' })
  const byField = Object.fromEntries(candidates.map((c) => [c.field, c.value]))
  assert.deepEqual(byField, {
    raceName: '2026上海马拉松',
    eventDate: '2026-11-15',
    groupName: '男子全程马拉松',
    bibNo: 'A12345',
    gunTime: '03:35:12',
    netTime: '03:30:08',
    rankOverall: 125,
    rankGender: 98,
    rankGroup: 12,
    totalOverall: 5000,
  })
  assert.deepEqual(candidates.map((c) => c.field), [
    'raceName', 'eventDate', 'groupName', 'bibNo', 'gunTime', 'netTime',
    'rankOverall', 'rankGender', 'rankGroup', 'totalOverall',
  ])

  // 时间 4:30:00 → 04:30:00；日期 2026/11/5、2026年11月5日 → 2026-11-05。
  const normalized = parseResultHtml(htmlPage('2026测试马拉松', `
    <div>比赛日期：2026/11/5</div>
    <div>净成绩：4:30:00</div>`))
  assert.equal(normalized.find((c) => c.field === 'eventDate').value, '2026-11-05')
  assert.equal(normalized.find((c) => c.field === 'netTime').value, '04:30:00')

  const cnDate = parseResultHtml(htmlPage('2026测试马拉松', '<div>比赛日期：2026年11月5日</div>'))
  assert.equal(cnDate.find((c) => c.field === 'eventDate').value, '2026-11-05')

  // 非法值被丢弃（不合法时间/名次 0/非法日期/过长组别）。
  const invalid = parseResultHtml(htmlPage('2026测试马拉松', `
    <table>
      <tr><th>比赛日期</th><td>2026-02-30</td></tr>
      <tr><th>净成绩</th><td>25:60:00</td></tr>
      <tr><th>总名次</th><td>0</td></tr>
      <tr><th>参赛组别</th><td>${'超长组别'.repeat(20)}</td></tr>
    </table>`))
  const fields = invalid.map((c) => c.field)
  assert.deepEqual(fields, ['raceName'])

  // 名次大于人数时丢弃人数。
  const inconsistent = parseResultHtml(htmlPage('2026测试马拉松', `
    <table>
      <tr><th>总名次</th><td>100</td></tr>
      <tr><th>总人数</th><td>50</td></tr>
    </table>`))
  const map = Object.fromEntries(inconsistent.map((c) => [c.field, c.value]))
  assert.equal(map.rankOverall, 100)
  assert.equal('totalOverall' in map, false)
})

test('解析：单行成绩表按表头映射且忽略姓名；只有净成绩时不编造枪声；单时间归入净成绩', () => {
  const single = parseResultHtml(htmlPage('2026北京马拉松', `
    <table>
      <tr><th>姓名</th><th>参赛号</th><th>组别</th><th>枪声成绩</th><th>净成绩</th><th>总名次</th><th>性别名次</th></tr>
      <tr><td>张三</td><td>B7788</td><td>男子 30K</td><td>04:10:05</td><td>04:02:33</td><td>15</td><td>12</td></tr>
    </table>`))
  const byField = Object.fromEntries(single.map((c) => [c.field, c.value]))
  assert.equal(byField.raceName, '2026北京马拉松')
  assert.equal(byField.groupName, '男子 30K')
  assert.equal(byField.bibNo, 'B7788')
  assert.equal(byField.gunTime, '04:10:05')
  assert.equal(byField.netTime, '04:02:33')
  assert.equal(byField.rankOverall, 15)
  assert.equal(byField.rankGender, 12)
  assert.equal(JSON.stringify(single).includes('张三'), false)

  const netOnly = parseResultHtml(htmlPage('2026南京半程马拉松', `
    <div>参赛组别：男子半程</div>
    <div>净成绩：01:45:30</div>`))
  const netOnlyMap = Object.fromEntries(netOnly.map((c) => [c.field, c.value]))
  assert.equal(netOnlyMap.netTime, '01:45:30')
  assert.equal('gunTime' in netOnlyMap, false)

  const singleTime = parseResultHtml(htmlPage('2026苏州马拉松', '<p>参赛号码 A1234</p><p>完赛时间 04:00:00</p>'))
  const singleTimeMap = Object.fromEntries(singleTime.map((c) => [c.field, c.value]))
  assert.equal(singleTimeMap.netTime, '04:00:00')
  assert.equal('gunTime' in singleTimeMap, false)
  assert.equal(singleTimeMap.bibNo, 'A1234')

  // 仅有单个未标注时间时归入净成绩，不编造枪声。
  const bareTime = parseResultHtml(htmlPage('2026扬州半程马拉松', '<p>我的成绩 02:00:00</p>'))
  const bareMap = Object.fromEntries(bareTime.map((c) => [c.field, c.value]))
  assert.equal(bareMap.netTime, '02:00:00')
  assert.equal('gunTime' in bareMap, false)
})

test('解析：多行成绩表不猜个人字段、不返回姓名/证件号/手机号/号码布列表', () => {
  const html = htmlPage('2026杭州马拉松成绩查询', `
    <table>
      <tr><th>姓名</th><th>证件号</th><th>手机号</th><th>参赛号</th><th>组别</th><th>枪声成绩</th><th>净成绩</th><th>总名次</th></tr>
      <tr><td>张三</td><td>310101199001011234</td><td>13800138000</td><td>A001</td><td>男子全程</td><td>03:00:00</td><td>02:58:00</td><td>1</td></tr>
      <tr><td>李四</td><td>310101199002021234</td><td>13800138001</td><td>A002</td><td>男子全程</td><td>03:05:00</td><td>03:02:00</td><td>2</td></tr>
      <tr><td>王五</td><td>310101199003031234</td><td>13800138002</td><td>A003</td><td>女子全程</td><td>03:10:00</td><td>03:08:00</td><td>3</td></tr>
    </table>`)
  const candidates = parseResultHtml(html)
  const fields = candidates.map((c) => c.field)
  assert.deepEqual(fields, ['raceName'])
  assert.equal(candidates[0].value, '2026杭州马拉松')
  const serialized = JSON.stringify(candidates)
  for (const secret of ['张三', '李四', '王五', 'A001', 'A002', '13800138000', '310101199001011234', '02:58:00']) {
    assert.equal(serialized.includes(secret), false, secret)
  }

  // 每行自带标签的多行表同样不猜主体。
  const labeledRows = parseResultHtml(htmlPage('2026宁波马拉松', `
    <table>
      <tr><td>净成绩</td><td>03:00:00</td><td>总名次</td><td>1</td></tr>
      <tr><td>净成绩</td><td>03:05:00</td><td>总名次</td><td>2</td></tr>
    </table>`))
  assert.deepEqual(labeledRows.map((c) => c.field), ['raceName'])

  // 多行成绩表上方有明确的个人成绩汇总表时，以汇总表为准，不猜表格行。
  const withSummary = parseResultHtml(htmlPage('2026温州马拉松', `
    <div>姓名：张三</div>
    <table>
      <tr><th>净成绩</th><td>03:30:08</td></tr>
      <tr><th>枪声成绩</th><td>03:32:00</td></tr>
      <tr><th>参赛号码</th><td>A999</td></tr>
    </table>
    <table>
      <tr><th>选手</th><th>净成绩</th></tr>
      <tr><td>李四</td><td>03:00:00</td></tr>
      <tr><td>王五</td><td>03:05:00</td></tr>
    </table>`))
  const summaryMap = Object.fromEntries(withSummary.map((c) => [c.field, c.value]))
  assert.equal(summaryMap.netTime, '03:30:08')
  assert.equal(summaryMap.gunTime, '03:32:00')
  assert.equal(summaryMap.bibNo, 'A999')
  assert.equal(JSON.stringify(withSummary).includes('李四'), false)
})

test('解析：忽略脚本/样式中的伪字段；英文标签与标题日期；空页面/JS 壳无候选', () => {
  const scriptOnly = `<html><head><title>2026上海马拉松</title>
    <script>const fake = "净成绩 02:00:00 总名次 1";</script>
    <style>.x{content:"枪声成绩 01:00:00"}</style></head>
    <body><p>${'赛事公告正文。'.repeat(10)}</p></body></html>`
  const parsed = parseResultHtml(scriptOnly)
  assert.deepEqual(parsed.map((c) => c.field), ['raceName'])

  // JS 壳/无正文空壳页即使有 title 也不产生候选。
  assert.deepEqual(parseResultHtml('<html><head><title>Loading...</title></head><body><script src="/app.js"></script></body></html>'), [])
  assert.deepEqual(parseResultHtml('<html><body><div id="app"></div><script src="/app.js"></script></body></html>'), [])

  const english = parseResultHtml(htmlPage('2026 Xiamen Marathon Results', `
    <div>Gun Time: 3:35:12</div>
    <div>Net Time: 3:30:08</div>
    <div>Overall Rank: 125</div>`))
  const map = Object.fromEntries(english.map((c) => [c.field, c.value]))
  assert.equal(map.gunTime, '03:35:12')
  assert.equal(map.netTime, '03:30:08')
  assert.equal(map.rankOverall, 125)

  const titleDate = parseResultHtml('<html><head><title>2026北京马拉松（2026年10月18日）成绩查询</title></head><body><h1>2026北京马拉松</h1></body></html>')
  const titleMap = Object.fromEntries(titleDate.map((c) => [c.field, c.value]))
  assert.equal(titleMap.eventDate, '2026-10-18')
  assert.match(titleMap.raceName, /北京马拉松/)

  assert.deepEqual(parseResultHtml(''), [])
  assert.deepEqual(parseResultHtml('<html><body></body></html>'), [])
  assert.deepEqual(parseResultHtml(null), [])
})

test('解析：多行列表页带组别等页面级键值表时仍按列表页处理，不猜个人成绩', () => {
  const candidates = parseResultHtml(`<html><head><title>2026 某某马拉松 成绩查询</title></head><body>
  <table><tr><td>组别</td><td>半程马拉松</td></tr></table>
  <p>冠军成绩 1:05:32。</p>
  <table><tr><th>名次</th><th>姓名</th><th>枪声成绩</th><th>净成绩</th></tr>
  <tr><td>1</td><td>张三</td><td>1:10:00</td><td>1:09:00</td></tr>
  <tr><td>2</td><td>李四</td><td>1:11:00</td><td>1:10:00</td></tr></table></body></html>`)
  const map = Object.fromEntries(candidates.map((c) => [c.field, c.value]))
  assert.equal(map.raceName, '2026 某某马拉松')
  assert.equal(map.groupName, '半程马拉松')
  for (const field of ['gunTime', 'netTime', 'bibNo', 'rankOverall', 'rankGender', 'rankGroup']) {
    assert.equal(field in map, false, field)
  }
  assert.equal(JSON.stringify(candidates).includes('01:05:32'), false)
  assert.equal(JSON.stringify(candidates).includes('1:09:00'), false)
})

test('解析：自由文本组别只认明确标签，过滤导航与提示语', () => {
  const prompt = parseResultHtml(`<html><head><title>2026上海马拉松成绩查询</title></head><body><p>请选择组别查询成绩</p><table><tr><th>姓名</th><th>净成绩</th></tr><tr><td>李四</td><td>01:00:00</td></tr><tr><td>王五</td><td>01:05:00</td></tr></table></body></html>`)
  assert.equal(prompt.some((c) => c.field === 'groupName'), false)
  const nav = parseResultHtml(`<html><head><title>2026上海马拉松</title></head><body><nav><a>项目介绍</a><a>赛事规程</a></nav><table><tr><th>姓名</th><th>净成绩</th></tr><tr><td>李四</td><td>01:00:00</td></tr><tr><td>王五</td><td>01:05:00</td></tr></table></body></html>`)
  assert.equal(nav.some((c) => c.field === 'groupName'), false)
  // 明确标签仍能提取
  const explicit = parseResultHtml(htmlPage('2026上海马拉松', '<p>参赛组别：男子全程马拉松</p><p>净成绩：03:30:08</p>'))
  assert.equal(explicit.find((c) => c.field === 'groupName')?.value, '男子全程马拉松')
})

test('解析：比赛日期不被报名起止日期抢占；仅报名日期时不产 eventDate', () => {
  const page = (body) => parseResultHtml(`<html><head><title>2026城市马拉松</title></head><body>${body}</body></html>`)
    .filter((c) => c.field === 'eventDate')
  assert.deepEqual(page('<p>报名时间：2026-01-10 至 2026-02-20</p><p>比赛日期：2026-03-15</p>'),
    [{ field: 'eventDate', label: '比赛日期', value: '2026-03-15' }])
  assert.deepEqual(page('<p>报名时间：2026-01-10 至 2026-02-20</p>'), [])
  assert.deepEqual(page('<p>报名截止：2026-01-10</p>'), [])
  // 弱关键词「日期」与强关键词「比赛日期」并存时优先强关键词。
  assert.deepEqual(page('<p>更新日期：2026-01-05</p><p>比赛日期：2026-03-15</p>'),
    [{ field: 'eventDate', label: '比赛日期', value: '2026-03-15' }])
})

test('解析：大量未闭合/重复开始标签输入下线性返回', () => {
  for (const snippet of ['<meta ', '<table>', '<script>', '<script ', '<!--']) {
    const html = snippet.repeat(60_000)
    const started = performance.now()
    const result = parseResultHtml(html, {})
    const elapsed = performance.now() - started
    assert.ok(Array.isArray(result), snippet)
    assert.ok(elapsed < 2000, `${snippet} parse took ${elapsed.toFixed(0)}ms`)
  }
})

test('解析：实体解码后的标题/一级标题不残留标签与尖括号', () => {
  const title = parseResultHtml('<html><head><title>&lt;script&gt;alert(1)&lt;/script&gt;2026马拉松</title></head><body></body></html>')
  const titleMap = Object.fromEntries(title.map((c) => [c.field, c.value]))
  assert.equal(/[<>]/.test(titleMap.raceName), false)
  assert.equal(/script/i.test(titleMap.raceName), false)
  assert.match(titleMap.raceName, /2026马拉松/)
  const h1 = parseResultHtml('<html><body><h1>&lt;img src=x onerror=1&gt;2026马拉松</h1><p>参赛组别：男子全程</p></body></html>')
  const h1Race = h1.find((c) => c.field === 'raceName')
  assert.ok(h1Race)
  assert.equal(/[<>]/.test(h1Race.value), false)
  assert.match(h1Race.value, /2026马拉松/)
})

test('isChallengeShell：挑战页/空壳页判定不误伤正常成绩页', () => {
  assert.equal(isChallengeShell(htmlPage('2026上海马拉松', '<table><tr><th>净成绩</th><td>03:30:08</td></tr></table>')), false)
  assert.equal(isChallengeShell(RESULT_PAGE), false)
  assert.equal(isChallengeShell('<html><head><title>Just a moment...</title></head><body><script>window._cf_chl_opt={}</script></body></html>'), true)
  assert.equal(isChallengeShell('<html><body><script>challenge</script></body></html>'), true)
  assert.equal(isChallengeShell('<html><body><div id="app"></div><script src="/app.js"></script></body></html>'), true)
  assert.equal(isChallengeShell('<html><body>请完成人机验证</body></html>'), true)
  assert.equal(isChallengeShell('<html><body><p>2026上海马拉松成绩</p><p>净成绩 03:30:08</p></body></html>'), false)
  // 明确验证特征但正文较长（>500 字）时不误判。
  const longText = '2026上海马拉松成绩公告。' + '选手成绩已公布。'.repeat(80) + ' verify your result at the desk.'
  assert.equal(isChallengeShell(htmlPage('2026上海马拉松', `<p>${longText}</p>`)), false)
  // 弱特征 verify 不再单独把 1KB 内的正常英文成绩页判为挑战页。
  const shortEnglish = htmlPage('2026 Shanghai Marathon Results', '<div>Please verify your result. Net Time 3:30:08</div>')
  assert.ok(Buffer.byteLength(shortEnglish) < 1024)
  assert.equal(isChallengeShell(shortEnglish), false)
  const parsedShort = Object.fromEntries(parseResultHtml(shortEnglish).map((c) => [c.field, c.value]))
  assert.equal(parsedShort.netTime, '03:30:08')
  // 与 human/browser 等词共现时仍视为挑战页。
  assert.equal(isChallengeShell('<html><body>Please verify your browser is supported</body></html>'), true)
})

test('服务端错误响应结构：所有拒绝错误带 exposeCode、status 与中文文案', async () => {
  for (const code of ['invalid_url', 'blocked_target', 'robots_disallowed', 'too_many_redirects', 'response_too_large', 'unsupported_content', 'access_blocked', 'rate_limited', 'fetch_failed', 'timeout']) {
    const error = new UrlImportError(code, IMPORT_MESSAGES[code], { status: 422, retryAfterSeconds: code === 'rate_limited' ? 5 : undefined })
    assert.equal(error.code, code)
    assert.equal(error.exposeCode, true)
    assert.equal(error.status, 422)
    assert.equal(typeof error.message, 'string')
    if (code === 'rate_limited') assert.equal(error.retryAfterSeconds, 5)
  }
  for (const [code, message] of Object.entries(IMPORT_MESSAGES)) {
    if (code === 'rate_limited') {
      assert.equal(message, '操作过于频繁，请稍后再试')
      continue
    }
    if (code === 'parse_failed') {
      assert.equal(message, '该来源暂不支持自动识别，请手动填写并附来源链接')
      continue
    }
    assert.match(message, /^该来源/, code)
    assert.match(message, /手动填写/, code)
  }
})
