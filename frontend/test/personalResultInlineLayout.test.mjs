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
  assert.match(css, /\.personal-result-form \.result-time-control \{ grid-column: 2 \}/)
  assert.doesNotMatch(detail, /<textarea|id="result-notes"/)
  assert.match(picker, /<label htmlFor=\{id\} className="result-time-label">\{label\}<\/label>/)
  assert.match(picker, /aria-describedby=\{message \? errorId : reading \? readingId : undefined\}/)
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
  assert.match(css, /\.track-card-body \{\s*display: grid; grid-template-columns: minmax\(0, 1fr\); gap: var\(--space-4\);\s*align-items: start; min-width: 0;\s*\}/)
  assert.match(css, /@media \(min-width: 1025px\) \{[\s\S]*?\.track-card-body:has\(\.personal-result-splits-table\) \{\s*grid-template-columns: minmax\(0, 1\.15fr\) minmax\(0, 1fr\);\s*align-items: stretch;\s*\}/)
  assert.match(css, /@media \(max-width: 1024px\) \{\s*\.track-card-body \{ grid-template-columns: minmax\(0, 1fr\); align-items: start; \}\s*\}/)
  assert.match(css, /\.personal-result-track-status \.personal-result-splits \{\s*grid-column: auto; margin-top: 0; padding-top: 0; border-top: 0; min-width: 0;\s*\}/)
  assert.match(css, /\.personal-result-splits \{\s*grid-column: 1 \/ -1;/)
})

test('分段区域无纵向/横向滚动条，宽屏并排时地图与分段整体等高', () => {
  // 分段按行数自然撑开：无 max-height/overflow，容器宽度自适应，表格不再强制最小宽度
  assert.doesNotMatch(css, /personal-result-splits-scroll/)
  assert.doesNotMatch(css, /max-height: 380px/)
  assert.match(css, /\.personal-result-splits-wrap \{\s*max-width: 100%;\s*min-width: 0;\s*border: 1px solid var\(--border\);/)
  assert.doesNotMatch(css, /\.personal-result-splits-wrap \{[^}]*overflow/)
  assert.match(css, /\.personal-result-splits-table \{\s*width: 100%;\s*border-collapse: collapse;/)
  assert.doesNotMatch(css, /\.personal-result-splits-table \{[^}]*min-width/)
  assert.doesNotMatch(css, /\.personal-result-splits-table \{[^}]*overflow-x/)
  // 宽屏并排等高：地图区域随分段撑开的高度铺满，窄屏保持固定高度
  assert.match(css, /\.track-card-body:has\(\.personal-result-splits-table\) \.track-card-map-pane \{\s*grid-template-rows: minmax\(0, 1fr\);\s*\}/)
  assert.match(css, /\.track-card-body:has\(\.personal-result-splits-table\) \.track-card-map-pane \.track-map-body \{\s*height: 100%; min-height: 0;\s*grid-template-rows: minmax\(0, 1fr\) auto;\s*\}/)
  // 等高布局下地图视口为定位上下文（保留 280px 最小高度），画布绝对定位铺满：
  // SVG 的 viewBox 宽高比不能参与网格尺寸计算，否则 ResizeObserver 用取整后的
  // clientHeight 回写 viewBox 时会在部分宽度形成持续增高循环（如 1280px + 25 行分段）。
  assert.match(css, /\.track-card-body:has\(\.personal-result-splits-table\) \.track-card-map-pane \.track-map-viewport \{\s*position: relative; min-height: 280px; height: 100%;\s*\}/)
  assert.match(css, /\.track-card-body:has\(\.personal-result-splits-table\) \.track-card-map-pane \.track-map-canvas,\s*\.track-card-body:has\(\.personal-result-splits-table\) \.track-card-map-pane \.track-map-svg \{\s*position: absolute; inset: 0; width: 100%; height: 100%; min-height: 0;\s*\}/)
  assert.match(css, /\.track-map-canvas, \.track-map-svg \{ height: 280px \}/)
})
