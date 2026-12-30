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

test('track field block keeps map and per-km splits in one full-width column', () => {
  // The generic hint rule pushes hints to grid column 2; the track block has no
  // explicit two-column template, so without an override it created an implicit
  // second column that squeezed the map (mobile) and left the splits table beside
  // the map instead of below it.
  assert.match(css, /\.field-block\.personal-result-track-status \{\s*display: grid; grid-template-columns: minmax\(0, 1fr\);/)
  assert.match(css, /\.field-block\.personal-result-track-status > \* \{ min-width: 0 \}/)
  assert.match(css, /\.personal-result-form \.field-block\.personal-result-track-status > \.personal-result-official-hint \{ grid-column: 1 \}/)
  assert.match(css, /\.personal-result-splits \{\s*grid-column: 1 \/ -1;/)
})
