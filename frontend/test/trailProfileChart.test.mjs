// 轨迹海拔剖面：标题 id 必须唯一，重复渲染多张轨迹卡片时不产生重复 DOM id。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { transformSync } from 'esbuild'
import { JSDOM } from 'jsdom'
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { buildElevationProfile } from '../src/data/trailProfile.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const source = readFileSync(new URL('../src/components/TrailProfileChart.jsx', import.meta.url), 'utf8')
const code = transformSync(
  source.replace(/^import .*$/gm, '').replace('export default function TrailProfileChart', 'function TrailProfileChart'),
  { loader: 'jsx' },
).code

const TrailProfileChart = new Function(
  'React', 'useEffect', 'useId', 'useMemo', 'useState',
  'fetchGpxTrack', 'parseGpxAsync', 'buildElevationProfile',
  `${code}; return TrailProfileChart`,
)(
  React, React.useEffect, React.useId, React.useMemo, React.useState,
  async () => '', async () => null, buildElevationProfile,
)

test('TrailProfileChart 使用 useId 生成唯一标题 id 并被 aria-labelledby 引用', async (t) => {
  assert.match(source, /import \{[^}]*useId[^}]*\} from 'react'/)
  assert.doesNotMatch(source, /personal-trail-profile-title/)
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost' })
  globalThis.window = dom.window
  globalThis.document = dom.window.document
  const root = createRoot(dom.window.document.getElementById('root'))
  t.after(async () => {
    await act(async () => root.unmount())
    dom.window.close()
    delete globalThis.window
    delete globalThis.document
  })
  await act(async () => {
    root.render(React.createElement(
      'div',
      null,
      React.createElement(TrailProfileChart, { trackName: 'A' }),
      React.createElement(TrailProfileChart, { trackName: 'B' }),
    ))
  })
  const sections = [...document.querySelectorAll('section.trail-profile')]
  assert.equal(sections.length, 2)
  const ids = sections.map((section) => {
    const labelledby = section.getAttribute('aria-labelledby')
    const heading = section.querySelector('h4')
    assert.ok(labelledby)
    assert.equal(heading.getAttribute('id'), labelledby)
    return heading.getAttribute('id')
  })
  assert.notEqual(ids[0], ids[1])
  assert.equal(new Set(ids).size, 2)
})
