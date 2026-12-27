import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')
const css = read('../src/styles.css')
const raceCard = read('../src/components/RaceCard.jsx')
const myRaces = read('../src/pages/MyRaces.jsx')

function rule(selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const matches = [...css.matchAll(new RegExp(`^\\s*${escaped}\\s*\\{([^}]*)\\}`, 'gm'))]
  return matches.map(([, body]) => body).join(' ')
}

test('卡片网格等高拉伸， card-subline 吸收标题行数差异', () => {
  assert.match(rule('#race-results .grid'), /align-items:\s*stretch/)
  assert.match(rule('#race-results .card'), /display:\s*flex/)
  assert.match(rule('#race-results .card'), /flex-direction:\s*column/)
  assert.match(rule('#race-results .card-subline'), /(?:flex-grow:\s*1|flex:\s*1)/)
  assert.match(rule('.card-subline'), /flex-direction:\s*column/)
  // 不能让 card-foot 自己吃掉剩余空间，否则地址仍会跟着标题上移。
  assert.doesNotMatch(rule('#race-results .card-foot'), /margin-top:\s*auto/)
  assert.doesNotMatch(rule('.my-race-card .card-foot'), /margin-top:\s*auto/)
})

test('地址贴在横虚线上方，与 card-foot 之间保持固定间距', () => {
  assert.match(rule('.card-subline .meta'), /margin-top:\s*auto/)
  assert.match(rule('.card-subline .meta'), /margin-bottom:\s*0/)
  assert.match(rule('.card-subline'), /margin-bottom:\s*var\(--space-3\)/)
  assert.match(rule('.card-foot'), /border-top:\s*1px dashed/)
  assert.match(css, /--space-3:\s*12px/)
})

test('RaceCard 与 MyRaces 卡片均把地址放在 card-subline 末尾且位于 card-foot 之前', () => {
  for (const source of [raceCard, myRaces]) {
    const subline = source.indexOf('<div className="card-subline">')
    const tags = source.indexOf('<span className="card-tags">', subline)
    const meta = source.indexOf('<div className="meta">', tags)
    const location = source.indexOf('{cardLocation(', meta)
    const sublineEnd = source.indexOf('</div>', location)
    const foot = source.indexOf('<div className="card-foot">', sublineEnd)
    assert.ok(subline > 0 && tags > subline && meta > tags && location > meta, '地点应位于 card-subline 内')
    assert.ok(sublineEnd > location && foot > sublineEnd, 'card-foot 应紧随 card-subline 之后')
    assert.ok(source.slice(subline, foot).includes('</div>'), 'card-subline 必须闭合')
  }
})

test('标题 1–4 行时地址相对横虚线的位置恒定', () => {
  const root = rule(':root')
  const space3 = Number(root.match(/--space-3:\s*(\d+)px/)?.[1] || 12)
  const footRule = rule('.card-foot')
  const footPaddingTop = Number(footRule.match(/padding-top:\s*(\d+)px/)?.[1] || 14)
  const footPaddingBottom = Number(footRule.match(/padding-bottom:\s*var\(--space-1\)/) ? 4 : 0)
  const cardPadding = 16
  const cardHeight = 260
  const footHeight = footPaddingTop + 16 + footPaddingBottom
  const topHeight = 24 + 12 // card-top + margin-bottom
  const tagsHeight = 22
  const sublineGap = 8
  const metaHeight = 16

  const sublineGrow = /flex-grow:\s*1|flex:\s*1/.test(rule('#race-results .card-subline')) ? 1 : 0
  const metaAuto = /margin-top:\s*auto/.test(rule('.card-subline .meta'))
  const footAuto = /margin-top:\s*auto/.test(rule('#race-results .card-foot'))
    || /margin-top:\s*auto/.test(rule('.my-race-card .card-foot'))

  // 模拟 flex 列布局：auto 外边距先吸收剩余空间，flex-grow 再撑开 card-subline。
  const layout = (lines, overrideFootAuto = footAuto) => {
    const titleHeight = 20 * lines + 10
    const fixed = topHeight + titleHeight + tagsHeight + sublineGap + metaHeight + footHeight + space3
    const free = Math.max(0, cardHeight - 2 * cardPadding - fixed)
    const footMarginTop = overrideFootAuto ? free : 0
    const sublineExtra = overrideFootAuto ? 0 : sublineGrow * free
    const metaExtra = metaAuto ? sublineExtra : 0
    const dashedLineY = cardPadding + topHeight + titleHeight + tagsHeight + sublineGap + metaHeight + metaExtra + space3 + footMarginTop
    const metaBottom = cardPadding + topHeight + titleHeight + tagsHeight + sublineGap + metaHeight + metaExtra
    return { dashedLineY, metaBottom, gapToDashedLine: dashedLineY - metaBottom, free }
  }

  const actual = [1, 2, 3, 4].map((lines) => ({ lines, ...layout(lines) }))
  for (const pos of actual) {
    assert.equal(pos.gapToDashedLine, space3, `${pos.lines} 行标题时地址与横虚线间距应固定`)
    assert.equal(pos.metaBottom, actual[0].metaBottom, `${pos.lines} 行标题时地址不应上移`)
    assert.equal(pos.dashedLineY, actual[0].dashedLineY, `${pos.lines} 行标题时横虚线位置应固定`)
  }
  // 若仍由 card-foot 的 margin-top:auto 吸收剩余空间，短标题会让地址上移，当前规则必须避免这种回归。
  const legacyGaps = [1, 2, 3, 4].map((lines) => layout(lines, true).gapToDashedLine)
  assert.ok(new Set(legacyGaps).size > 1, '测试用例应能区分旧的 card-foot 自动留白布局')
})
