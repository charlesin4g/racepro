// 赛历范围切换：翻页后切到其它范围再切回原范围，必须回到第一页而不是沿用旧范围的 pending 偏移。
import test from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { useCalendarRaces } from '../src/hooks/useRaceFeed.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const RANGES = {
  '7': { from: '2026-12-31', to: '2027-01-06' },
  '30': { from: '2026-12-31', to: '2027-01-29' },
}

async function setup(t) {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost' })
  globalThis.window = dom.window
  globalThis.document = dom.window.document
  const calls = []
  const pages = {
    0: { races: [{ id: 'r0' }, { id: 'r1' }], hasMore: true, total: 4 },
    2: { races: [{ id: 'r2' }, { id: 'r3' }], hasMore: false, total: 4 },
  }
  const fetcher = async (url) => {
    const params = new URLSearchParams(url.split('?')[1])
    const offset = Number(params.get('offset'))
    calls.push({ from: params.get('dateFrom'), to: params.get('dateTo'), offset })
    const page = pages[offset] || { races: [], hasMore: false, total: 4 }
    return { ...page, total: 4 }
  }
  let latest = null
  let setRange = () => {}
  function Probe() {
    const [range, set] = React.useState('7')
    setRange = set
    const rangeInfo = RANGES[range]
    latest = useCalendarRaces(range, rangeInfo?.from || '', rangeInfo?.to || '', { fetcher })
    return null
  }
  const root = createRoot(document.getElementById('root'))
  await act(async () => { root.render(React.createElement(Probe)) })
  const flush = async () => {
    await act(async () => {
      for (let i = 0; i < 6; i += 1) await Promise.resolve()
    })
  }
  await flush()
  t.after(async () => {
    await act(async () => root.unmount())
    dom.window.close()
    delete globalThis.window
    delete globalThis.document
  })
  return {
    calls,
    flush,
    get latest() { return latest },
    setRange: async (range) => {
      await act(async () => { setRange(range) })
      await flush()
    },
    loadMore: async () => {
      await act(async () => { latest.loadMore() })
      await flush()
    },
  }
}

test('赛历翻页后切范围再切回，回到第一页而非沿用旧范围偏移', async (t) => {
  const ui = await setup(t)
  assert.deepEqual(ui.calls.map((c) => c.offset), [0])
  assert.deepEqual(ui.latest.races.map((r) => r.id), ['r0', 'r1'])
  assert.equal(ui.latest.offset, 2)
  assert.equal(ui.latest.hasMore, true)

  await ui.loadMore()
  assert.deepEqual(ui.calls.map((c) => c.offset), [0, 2])
  assert.deepEqual(ui.latest.races.map((r) => r.id), ['r0', 'r1', 'r2', 'r3'])
  assert.equal(ui.latest.hasMore, false)

  await ui.setRange('30')
  assert.equal(ui.calls.at(-1).offset, 0)
  assert.equal(ui.calls.at(-1).to, RANGES['30'].to)

  await ui.setRange('7')
  assert.equal(ui.calls.at(-1).offset, 0)
  assert.equal(ui.calls.at(-1).from, RANGES['7'].from)
  assert.deepEqual(ui.latest.races.map((r) => r.id), ['r0', 'r1'])
  assert.equal(ui.latest.offset, 2)
  assert.equal(ui.latest.hasMore, true)
})

test('赛历加载第二页后切到「全部」再切回，也重新从第一页开始', async (t) => {
  const ui = await setup(t)
  await ui.loadMore()
  assert.deepEqual(ui.latest.races.map((r) => r.id), ['r0', 'r1', 'r2', 'r3'])
  const beforeAll = ui.calls.length
  await ui.setRange('all')
  assert.equal(ui.calls.length, beforeAll)
  assert.equal(ui.latest.key, 'all')
  assert.deepEqual(ui.latest.races, [])
  await ui.setRange('7')
  assert.equal(ui.calls.at(-1).offset, 0)
  assert.deepEqual(ui.latest.races.map((r) => r.id), ['r0', 'r1'])
})
