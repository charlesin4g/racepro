// 个人成绩编辑表单第 2 批 5 项设计反馈回归测试（GPX 地图、表单字段与文案）。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  MAX_TRACK_POINTS,
  fetchGpxTrack,
  parseGpxAsync,
  parseGpxPoints,
  projectTrackToSvg,
  trackMapUrl,
} from '../src/data/gpx.js'
import {
  AMAP_SCRIPT_VERSION,
  getAmapScriptUrl,
  readBrowserMapConfig,
  resolveMapConfig,
  selectMapProvider,
} from '../src/data/mapAdapter.js'
import {
  TRACK_COLOR_FALLBACKS,
  TRACK_COLOR_TOKENS,
  TRACK_MAP_ADAPTERS,
  getTrackMapAdapter,
  readTrackColors,
  renderAmapTrack,
} from '../src/data/trackMapAdapters.js'
import { buildResultInput } from '../../backend/results.mjs'

const root = new URL('../', import.meta.url)
const detailSource = readFileSync(new URL('src/pages/MyRaceDetail.jsx', root), 'utf8')
const pickerSource = readFileSync(new URL('src/components/ResultTimePicker.jsx', root), 'utf8')
const trackMapSource = readFileSync(new URL('src/components/TrackMap.jsx', root), 'utf8')
const css = readFileSync(new URL('src/styles.css', root), 'utf8')
const formSection = detailSource.slice(detailSource.indexOf('function ResultForm'), detailSource.indexOf('function RaceResults'))
const resultsSection = detailSource.slice(detailSource.indexOf('function RaceResults'), detailSource.indexOf('function RacePhotos'))

const SAMPLE_GPX = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="racepro" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>race</name><trkseg>
    <trkpt lat="30.100" lon="120.100"><ele>12</ele></trkpt>
    <trkpt lat="30.200" lon="120.200"><ele>30</ele></trkpt>
    <trkpt lat="999" lon="120.300" />
    <trkpt lat="30.300" lon="120.300" />
  </trkseg></trk>
</gpx>`

test('反馈 1-3：编辑表单移除赛事名称/比赛日期/完赛状态，保存沿用当前赛事且默认完赛', () => {
  assert.doesNotMatch(formSection, /id="result-race-name"|id="result-event-date"|id="result-status"/)
  assert.doesNotMatch(formSection, /RESULT_STATUSES|完赛状态|赛事名称|比赛日期/)
  assert.doesNotMatch(formSection, /\{finished &&/)
  assert.match(formSection, /<section className="personal-result-section" aria-labelledby="result-section-time">/)
  assert.match(formSection, /<section className="personal-result-section" aria-labelledby="result-section-rank"/)
  assert.match(formSection, /id="result-itra-score"/)
  assert.match(resultsSection, /raceId: item\.raceId/)
  assert.match(resultsSection, /raceName: liveRace\?\.name \|\| item\.name \|\| form\.raceName \|\| ''/)
  assert.match(resultsSection, /eventDate: liveRace\?\.date \|\| item\.date \|\| form\.eventDate \|\| ''/)
  assert.match(resultsSection, /status: 'finished'/)

  // 保存提交的 payload 仍满足后端必填校验（raceName 非空、status 合法、eventDate 合法）。
  const submittedForm = {
    raceId: '1f0735c6-0a3c-4d4c-932b-551ed4bfcf52',
    raceName: '黄山国际登山挑战赛',
    eventDate: '2026-05-16',
    status: 'finished',
    gunTime: '02:40:00',
    rankOverall: '3',
  }
  const input = buildResultInput(submittedForm, {}, {})
  assert.equal(input.raceName, '黄山国际登山挑战赛')
  assert.equal(input.eventDate, '2026-05-16')
  assert.equal(input.status, 'finished')
  assert.equal(input.gunTime, '02:40:00')
  assert.equal(input.rankOverall, 3)
})

test('反馈 4：页面与该页组件不再出现（可选）标记，保留请选择组别提示', () => {
  assert.doesNotMatch(detailSource, /（可选）|\(可选\)/)
  assert.doesNotMatch(pickerSource, /（可选）|\(可选\)/)
  assert.match(formSection, /options=\{\[\{ value: '', label: '请选择组别' \}, \.\.\.groupOptions\]\}/)
  assert.match(formSection, /<label htmlFor="result-group" className="personal-result-group-label">参赛组别<\/label>/)
  assert.match(formSection, /<label htmlFor="result-bib">参赛号码<\/label>/)
  assert.doesNotMatch(formSection, /id="result-notes"|备注/)
  assert.match(pickerSource, /<span className="result-time-label" id=\{`\$\{id\}-label`\}>\{label\}<\/span>/)
})

test('反馈 5：GPX 解析、抽稀与 SVG 投影支持大轨迹且无 DOM 依赖', () => {
  const parsed = parseGpxPoints(SAMPLE_GPX)
  assert.equal(parsed.totalPoints, 3)
  assert.equal(parsed.truncated, false)
  assert.deepEqual(parsed.points, [
    { lat: 30.1, lon: 120.1, ele: 12 },
    { lat: 30.2, lon: 120.2, ele: 30 },
    { lat: 30.3, lon: 120.3 },
  ])
  assert.deepEqual(parsed.bounds, { minLat: 30.1, maxLat: 30.3, minLon: 120.1, maxLon: 120.3, hasPoints: true })

  const namespaced = parseGpxPoints('<gpx xmlns:g="http://www.topografix.com/GPX/1/1"><g:rte><g:rtept lat="31.1" lon="121.1" /></g:rte></gpx>')
  assert.equal(namespaced.totalPoints, 1)
  assert.equal(namespaced.points[0].lat, 31.1)
  assert.equal(parseGpxPoints('not gpx').totalPoints, 0)
  assert.equal(parseGpxPoints(SAMPLE_GPX, { maxPoints: 2 }).points.length, 2)
  assert.equal(parseGpxPoints(SAMPLE_GPX, { maxPoints: 2 }).truncated, true)
  assert.equal(parseGpxPoints(SAMPLE_GPX, { maxPoints: 2 }).points[1].lat, 30.3)

  const many = Array.from({ length: MAX_TRACK_POINTS + 500 }, (_, i) =>
    `<trkpt lat="${30 + i * 0.0001}" lon="${120 + i * 0.0001}" />`).join('')
  const large = parseGpxPoints(`<gpx><trk><trkseg>${many}</trkseg></trk></gpx>`)
  assert.equal(large.totalPoints, MAX_TRACK_POINTS + 500)
  assert.equal(large.points.length, MAX_TRACK_POINTS)
  assert.equal(large.truncated, true)

  const projected = projectTrackToSvg(parsed.points)
  assert.equal(projected.width, 640)
  assert.match(projected.path, /^M[\d.]+ [\d.]+ L/)
  assert.ok(projected.start.y > projected.end.y, '纬度增大时 SVG y 减小（北在上）')
  assert.ok(projected.start.x < projected.end.x, '经度增大时 SVG x 增大')
  const single = projectTrackToSvg([{ lat: 30, lon: 120 }])
  assert.ok(single.start.x > 0 && single.start.x < 640)
  assert.equal(projectTrackToSvg([]).path, '')
})

test('反馈 5：Web Worker 解析与主线程降级均可用', async () => {
  const mainThread = await parseGpxAsync(SAMPLE_GPX, { createWorker: null })
  assert.equal(mainThread.totalPoints, 3)

  let posted = null
  const mockWorker = {
    addEventListener(type, listener) { this[type] = listener },
    removeEventListener() {},
    postMessage(data) {
      posted = data
      this.message?.({ data: { id: data.id, result: parseGpxPoints(data.xml, { maxPoints: data.maxPoints }) } })
    },
    terminate() {},
  }
  const result = await parseGpxAsync(SAMPLE_GPX, {
    createWorker: () => mockWorker,
  })
  assert.equal(posted.xml, SAMPLE_GPX)
  assert.equal(result.totalPoints, 3)

  const errorWorker = {
    addEventListener(type, listener) { this[type] = listener },
    removeEventListener() {},
    postMessage() { this.error?.() },
    terminate() {},
  }
  const fallback = await parseGpxAsync(SAMPLE_GPX, { createWorker: () => errorWorker })
  assert.equal(fallback.totalPoints, 3, 'Worker 失败时回退主线程解析')
})

test('反馈 5：读取 GPX 走已认证的同源轨迹接口，并避免缓存旧轨迹', async () => {
  const originalFetch = globalThis.fetch
  const calls = []
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init })
    return { ok: true, text: async () => SAMPLE_GPX }
  }
  try {
    const xml = await fetchGpxTrack('/api/v1/results/7/track/file?v=old')
    assert.equal(xml, SAMPLE_GPX)
    assert.equal(calls[0].init.credentials, 'same-origin')
    await assert.rejects(() => fetchGpxTrack(''), /轨迹地址为空/)
    globalThis.fetch = async () => ({ ok: false })
    await assert.rejects(() => fetchGpxTrack('/api/v1/results/7/track/file'), /读取 GPX 轨迹失败/)
  } finally {
    globalThis.fetch = originalFetch
  }
  assert.equal(trackMapUrl({ id: '7', trackKey: 'tracks/u/v.gpx' }), '/api/v1/results/7/track/file?v=tracks%2Fu%2Fv.gpx')
  assert.equal(trackMapUrl({ id: '7' }), '')
})

test('反馈 5：地图适配层支持高德配置与免 Key 降级，不硬编码 Key', () => {
  assert.equal(AMAP_SCRIPT_VERSION, '2.0')
  assert.equal(selectMapProvider(resolveMapConfig({})), 'svg')
  assert.equal(selectMapProvider(resolveMapConfig({ env: { VITE_TRACK_MAP_PROVIDER: 'amap' } })), 'svg')
  assert.equal(selectMapProvider(resolveMapConfig({ env: { VITE_AMAP_JS_KEY: 'demo-key' } })), 'amap')
  assert.equal(selectMapProvider(resolveMapConfig({ runtime: { amapKey: 'runtime-key', provider: 'svg' } })), 'svg')
  assert.equal(getAmapScriptUrl(resolveMapConfig({})), '')
  assert.equal(getAmapScriptUrl(resolveMapConfig({ env: { VITE_AMAP_JS_KEY: 'demo-key' } })), 'https://webapi.amap.com/maps?v=2.0&key=demo-key')
  assert.equal(typeof readBrowserMapConfig({}).provider, 'string')

  const config = resolveMapConfig({ env: { VITE_AMAP_JS_KEY: 'demo-key' } })
  assert.deepEqual(Object.keys(TRACK_MAP_ADAPTERS), ['amap', 'svg'])
  assert.equal(getTrackMapAdapter(config).id, 'amap')
  assert.equal(getTrackMapAdapter(resolveMapConfig({})).id, 'svg')
  assert.equal(TRACK_MAP_ADAPTERS.amap.requiresKey, true)
  assert.equal(TRACK_MAP_ADAPTERS.svg.requiresKey, false)

  assert.match(trackMapSource, /getTrackMapAdapter\(config\)/)
  assert.match(trackMapSource, /parseGpxAsync\(xml\)/)
  assert.match(trackMapSource, /setState\(\(prev\) => \(\{ \.\.\.prev, provider: 'svg' \}\)\)/)
  assert.match(detailSource, /<TrackMap\s+trackUrl=\{trackUrl\}\s+trackName=\{trackName\}/)
  assert.match(detailSource, /trackUrl: trackMapUrl\(editingRecord\)/)
  assert.match(detailSource, /<TrackCard\s+mode="view"\s+trackUrl=\{trackMapUrl\(record\)\}/)
  assert.match(formSection, /<TrackCard\s+mode="edit"/)
  assert.doesNotMatch(trackMapSource, /收起轨迹地图|查看轨迹地图|defaultOpen|aria-expanded/)
  assert.match(css, /\.track-map-canvas, \.track-map-svg/)
})

test('高德地图渲染返回 cleanup.resize，供弹窗打开或容器尺寸变化时同步地图尺寸', () => {
  const created = []
  class FakeMap {
    constructor(el, opts) { this.el = el; this.opts = opts; this.resizeCalls = 0; this.destroyed = false; created.push(this) }
    add() {}
    setFitView() {}
    resize() { this.resizeCalls += 1 }
    destroy() { this.destroyed = true }
  }
  const AMap = { Map: FakeMap, Polyline: class {}, CircleMarker: class {} }
  const cleanup = renderAmapTrack({}, [{ lat: 30, lon: 120 }, { lat: 30.2, lon: 120.2 }], AMap)
  assert.equal(typeof cleanup.resize, 'function')
  cleanup.resize()
  cleanup.resize()
  assert.equal(created[0].resizeCalls, 2)
  cleanup()
  assert.equal(created[0].destroyed, true)
  assert.match(trackMapSource, /ResizeObserver/)
  assert.match(trackMapSource, /cleanup\.resize\(\)/)
})

test('轨迹颜色使用主题令牌：SVG 引用 CSS 变量，高德适配器从计算样式读取令牌', () => {
  const theme = readFileSync(new URL('src/theme.css', root), 'utf8')
  for (const token of ['--track-line', '--track-start', '--track-end', '--track-marker-stroke']) {
    assert.ok(css.includes(`${token}:`), `styles.css 缺少 ${token}`)
    assert.ok(theme.includes(`${token}:`), `theme.css 缺少 ${token}`)
  }
  assert.match(trackMapSource, /stroke="var\(--track-line\)"/)
  assert.match(trackMapSource, /fill="var\(--track-start\)"/)
  assert.match(trackMapSource, /fill="var\(--track-end\)"/)
  assert.match(trackMapSource, /stroke="var\(--track-marker-stroke\)"/)
  assert.doesNotMatch(trackMapSource, /fill="#16a34a"|fill="#dc2626"|stroke="#fff"/)

  const adapterSource = readFileSync(new URL('src/data/trackMapAdapters.js', root), 'utf8')
  assert.match(adapterSource, /getPropertyValue\(token\)/)
  assert.doesNotMatch(adapterSource, /strokeColor: '#|fillColor: index === 0 \? '#/)

  assert.deepEqual(TRACK_COLOR_TOKENS, {
    line: '--track-line',
    start: '--track-start',
    end: '--track-end',
    markerStroke: '--track-marker-stroke',
  })
  assert.match(TRACK_COLOR_FALLBACKS.line, /^#/)

  const tokenValues = {
    '--track-line': ' #2A6B50 ',
    '--track-start': '#1E5B3F',
    '--track-end': '#991B1B',
    '--track-marker-stroke': '#FBF8F1',
  }
  const fakeDocument = {
    documentElement: {},
    defaultView: {
      getComputedStyle: () => ({ getPropertyValue: (name) => tokenValues[name] || '' }),
    },
  }
  assert.deepEqual(readTrackColors(fakeDocument), {
    line: '#2A6B50',
    start: '#1E5B3F',
    end: '#991B1B',
    markerStroke: '#FBF8F1',
  })
  assert.deepEqual(readTrackColors(null), TRACK_COLOR_FALLBACKS)
  assert.deepEqual(readTrackColors({ documentElement: {}, defaultView: { getComputedStyle: () => ({ getPropertyValue: () => '' }) } }), TRACK_COLOR_FALLBACKS)

  const created = []
  class FakeMap { constructor(el, opts) { this.el = el; this.opts = opts; created.push(this) } add(item) { created.push(item) } setFitView() {} resize() {} destroy() {} }
  class FakePolyline { constructor(opts) { this.opts = opts } }
  class FakeCircleMarker { constructor(opts) { this.opts = opts } }
  const AMap = { Map: FakeMap, Polyline: FakePolyline, CircleMarker: FakeCircleMarker }
  const previousDocument = globalThis.document
  globalThis.document = fakeDocument
  try {
    renderAmapTrack({}, [{ lat: 30, lon: 120 }, { lat: 30.2, lon: 120.2 }], AMap)
  } finally {
    if (previousDocument === undefined) delete globalThis.document
    else globalThis.document = previousDocument
  }
  const polyline = created.find((item) => item instanceof FakePolyline)
  const markers = created.filter((item) => item instanceof FakeCircleMarker)
  assert.equal(polyline.opts.strokeColor, '#2A6B50')
  assert.equal(markers[0].opts.fillColor, '#1E5B3F')
  assert.equal(markers[1].opts.fillColor, '#991B1B')
  assert.equal(markers[0].opts.strokeColor, '#FBF8F1')
})
