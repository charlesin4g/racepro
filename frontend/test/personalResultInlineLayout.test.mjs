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
  assert.match(detail, /<textarea\s+id="result-notes"[\s\S]*?rows=\{3\}/)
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
