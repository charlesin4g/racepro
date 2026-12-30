import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8')
const detail = readFileSync(new URL('../src/pages/MyRaceDetail.jsx', import.meta.url), 'utf8')
const picker = readFileSync(new URL('../src/components/ResultTimePicker.jsx', import.meta.url), 'utf8')

test('shared result form keeps labels beside controls and hints below controls on narrow screens', () => {
  assert.match(css, /\.personal-result-form \.personal-result-fields \{ grid-template-columns: minmax\(0, 1fr\) \}/)
  assert.match(css, /\.personal-result-form \.field-block:not\(\.personal-result-track-status\) \{ display: grid; grid-template-columns: minmax\(0, 4\.5rem\) minmax\(0, 1fr\)/)
  assert.match(css, /\.personal-result-form \.field-block > \.personal-result-official-hint \{ grid-column: 2 \}/)
  assert.match(css, /\.personal-result-form \.result-time-units \{ grid-column: 2 \}/)
  assert.doesNotMatch(detail, /<textarea|id="result-notes"/)
  assert.match(picker, /role="group" aria-labelledby=\{`\$\{id\}-label`\}/)
  assert.match(picker, /aria-label=\{`\$\{label\}\$\{unitLabel\}`\}/)
})

test('desktop official comparison fields place hints in a third column', () => {
  assert.match(css, /@media \(min-width: 681px\) \{\s*\.personal-result-form \.field-block\.personal-result-official-field:not\(\.personal-result-track-status\) \{ grid-template-columns: minmax\(0, 4\.5rem\) minmax\(0, 1fr\) minmax\(0, 1fr\)/)
  assert.match(css, /\.personal-result-form \.personal-result-official-field > \.personal-result-official-hint \{ grid-column: 3; margin-top: 0 \}/)
  for (const id of ['net-distance', 'elevation-gain', 'elevation-loss']) {
    assert.match(detail, new RegExp(`<div className="field-block personal-result-official-field">\\s*<label htmlFor="result-${id}"`))
    assert.match(detail, new RegExp(`aria-describedby=\\{stats\\.[^?]+\\? 'result-${id}-official' : undefined\\}`))
    assert.match(detail, new RegExp(`<OfficialHint id="result-${id}-official"`))
  }
})

test('track card keeps map and per-km splits side by side on wide screens and stacked on narrow screens', () => {
  // 轨迹卡片根节点是单列容器，内部 .track-card-body 在宽屏有分段表时左右并排，≤1024px 上下堆叠。
  assert.match(css, /\.field-block\.personal-result-track-status \{\s*display: grid; grid-template-columns: minmax\(0, 1fr\); align-content: start;/)
  assert.match(css, /\.field-block\.personal-result-track-status > \* \{ min-width: 0 \}/)
  assert.match(css, /\.track-card-body \{\s*display: grid; grid-template-columns: minmax\(0, 1fr\); gap: var\(--space-4\);/)
  assert.match(css, /\.track-card-body \{[^}]*align-items: start; min-width: 0;\s*\}/)
  assert.match(css, /@media \(min-width: 1025px\) \{\s*\.track-card-body:has\(\.personal-result-splits-table\) \{\s*grid-template-columns: minmax\(0, 1\.15fr\) minmax\(0, 1fr\);/)
  assert.match(css, /@media \(max-width: 1024px\) \{\s*\.track-card-body \{ grid-template-columns: minmax\(0, 1fr\); \}\s*\}/)
  assert.match(css, /\.personal-result-track-status \.personal-result-splits \{\s*grid-column: auto; margin-top: 0; padding-top: 0; border-top: 0; min-width: 0;\s*\}/)
  assert.match(css, /\.personal-result-splits-scroll \{\s*max-width: 100%;\s*overflow-x: auto;/)
  assert.match(css, /\.personal-result-splits \{\s*grid-column: 1 \/ -1;/)
})
