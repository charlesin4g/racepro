import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { transformSync } from 'esbuild'
import { JSDOM } from 'jsdom'
import React, { act, useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const source = readFileSync(new URL('../src/components/Dropdown.jsx', import.meta.url), 'utf8')
const code = transformSync(
  source
    .replace(/^import .*$/gm, '')
    .replace('export default function Dropdown', 'function Dropdown'),
  { loader: 'jsx' },
).code
const Icon = () => null
const Dropdown = new Function('React', 'useEffect', 'useMemo', 'useRef', 'useState', 'IconCheck', 'IconChevronDown', `${code}; return Dropdown`)(
  React, useEffect, useMemo, useRef, useState, Icon, Icon,
)

const options = [
  { value: '', label: '全部组别' },
  { value: '50k', label: '50KM 组' },
  { value: '100k', label: '100KM 组' },
]

async function setup(t, initialValue = '50k', props = {}) {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost' })
  globalThis.window = dom.window
  globalThis.document = dom.window.document
  const changes = []
  function Harness() {
    const [value, setValue] = useState(initialValue)
    return React.createElement(Dropdown, {
      id: 'group-filter',
      label: '参赛组别',
      value,
      options,
      onChange: (next) => { changes.push(next); setValue(next) },
      ...props,
    })
  }
  const root = createRoot(document.getElementById('root'))
  await act(async () => root.render(React.createElement(Harness)))
  t.after(async () => {
    await act(async () => root.unmount())
    dom.window.close()
    delete globalThis.window
    delete globalThis.document
  })
  const trigger = () => document.getElementById('group-filter')
  const listbox = () => document.querySelector('[role="listbox"]')
  const optionsList = () => [...(listbox()?.querySelectorAll('[role="option"]') || [])]
  const key = async (node, name) => {
    const event = new window.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true })
    await act(async () => node.dispatchEvent(event))
    return event
  }
  return { dom, changes, trigger, listbox, optionsList, key }
}

test('Dropdown 触发器可访问名称同时包含字段名和当前选中值', async (t) => {
  const ui = await setup(t)
  const trigger = ui.trigger()
  assert.equal(trigger.getAttribute('aria-label'), '参赛组别：50KM 组')
  assert.equal(trigger.getAttribute('aria-haspopup'), 'listbox')
  assert.equal(trigger.getAttribute('aria-expanded'), 'false')
  assert.equal(ui.listbox().getAttribute('aria-label'), '参赛组别')
  assert.equal(ui.optionsList().find((node) => node.getAttribute('aria-selected') === 'true').textContent.trim(), '50KM 组')
})

test('Dropdown 键盘选择后触发器名称随当前值更新并保持 aria-expanded 状态', async (t) => {
  const ui = await setup(t, '50k', { ariaLabel: '筛选参赛组别' })
  const trigger = ui.trigger()
  assert.equal(trigger.getAttribute('aria-label'), '筛选参赛组别：50KM 组')
  await ui.key(trigger, 'ArrowDown')
  assert.equal(trigger.getAttribute('aria-expanded'), 'true')
  assert.equal(document.activeElement, ui.optionsList()[1])
  await ui.key(document.activeElement, 'ArrowDown')
  assert.equal(document.activeElement, ui.optionsList()[2])
  await ui.key(document.activeElement, 'Enter')
  assert.deepEqual(ui.changes, ['100k'])
  assert.equal(document.activeElement, trigger)
  assert.equal(trigger.getAttribute('aria-expanded'), 'false')
  assert.equal(trigger.getAttribute('aria-label'), '筛选参赛组别：100KM 组')
})

test('Dropdown Esc 关闭后焦点回到触发器且当前值不变', async (t) => {
  const ui = await setup(t)
  await ui.key(ui.trigger(), 'Enter')
  assert.equal(ui.trigger().getAttribute('aria-expanded'), 'true')
  assert.equal(document.activeElement, ui.optionsList()[1])
  const event = await ui.key(document.activeElement, 'Escape')
  assert.equal(event.defaultPrevented, true)
  assert.equal(ui.trigger().getAttribute('aria-expanded'), 'false')
  assert.equal(document.activeElement, ui.trigger())
  assert.equal(ui.trigger().getAttribute('aria-label'), '参赛组别：50KM 组')
  assert.deepEqual(ui.changes, [])
})

test('Dropdown 未传 ariaLabel 时使用 label', async (t) => {
  const ui = await setup(t, '50k', { label: '排序方式', options: [{ value: '50k', label: '最新' }] })
  assert.equal(ui.trigger().getAttribute('aria-label'), '排序方式：最新')
})

test('Dropdown 无 label 时回退到当前值', async (t) => {
  const ui = await setup(t, '50k', { label: undefined, options: [{ value: '50k', label: '最新' }] })
  assert.equal(ui.trigger().getAttribute('aria-label'), '最新')
})
