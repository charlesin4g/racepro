import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  GLIDE_DURATION,
  LIQUID_DURATION,
  LIQUID_EASING,
  LIQUID_FRAMES,
  LIQUID_LAG_LIMIT,
  LIQUID_RADIUS,
  LIQUID_WIDTH_HEADROOM,
  clipPathFor,
  lagAmount,
  leadCurve,
  sampleGeometry,
  sampleLiquidFrames,
  trailCurve,
} from '../src/components/liquidSegMotion.js'

const read = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8')
const motion = read('components/liquidSegMotion.js')
const hook = read('hooks/useLiquidSeg.js')
const css = read('liquidSeg.css')
const raceList = read('pages/RaceList.jsx')
const main = read('main.jsx')
const adminMain = readFileSync(new URL('../admin/main.jsx', import.meta.url), 'utf8')

const OLD_RECT = { left: 3, top: 3, width: 52, height: 43 }
const NEW_RECT = { left: 111, top: 3, width: 64, height: 43 }
const LAYOUT = { boxWidth: 178, boxHeight: 49, maxLabelWidth: 64 }
const EPS = 1e-9

const hexToRgb = (hex) => {
  const clean = hex.replace('#', '')
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean
  return [full.slice(0, 2), full.slice(2, 4), full.slice(4, 6)].map((v) => parseInt(v, 16))
}
const luminance = (hex) => {
  const channel = (value) => {
    const n = value / 255
    return n <= 0.03928 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4
  }
  const [r, g, b] = hexToRgb(hex).map(channel)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

test('液态曲线：lead 快起慢收、trail 过冲、lag 上限 84 且负值不截断', () => {
  assert.equal(leadCurve(0), 0)
  assert.equal(leadCurve(1), 1)
  assert.equal(trailCurve(0), 0)
  assert.equal(trailCurve(1), 1)
  assert.ok(leadCurve(0.5) > 0.5, 'lead 起步快于线性')
  assert.ok(trailCurve(0.5) > 0.5)
  assert.ok(trailCurve(0.9) > 1, 'trail 在后段过冲')
  assert.ok(trailCurve(0.9) > leadCurve(0.9))

  assert.equal(lagAmount(108, 0), 0)
  assert.equal(lagAmount(108, 1), 0)
  // dx 大于 84px 时 lag 的上限封顶
  assert.ok(Math.abs(lagAmount(1000, 0.5)) <= LIQUID_LAG_LIMIT + EPS)
  assert.equal(lagAmount(1000, 0.5), LIQUID_LAG_LIMIT * (leadCurve(0.5) - trailCurve(0.5)))
  // t 接近 1 时 trail 超过 lead，lag 为负（弹性回弹），不能 clamp 成 0
  assert.ok(lagAmount(108, 0.9) < 0)
  assert.equal(lagAmount(84, 0.9), lagAmount(500, 0.9))
})

test('采样几何：首帧等于旧矩形、末帧等于新矩形、宽度上限与压扁规律', () => {
  const start = sampleGeometry(OLD_RECT, NEW_RECT, LAYOUT.maxLabelWidth, 0)
  const end = sampleGeometry(OLD_RECT, NEW_RECT, LAYOUT.maxLabelWidth, 1)
  for (const key of ['left', 'top', 'width', 'height']) {
    assert.ok(Math.abs(start[key] - OLD_RECT[key]) < EPS, `首帧 ${key}`)
    assert.ok(Math.abs(end[key] - NEW_RECT[key]) < EPS, `末帧 ${key}`)
  }

  // t=0.5 的逐项手算：lead=0.875, trail=0.5625, lag=84*0.3125=26.25
  const mid = sampleGeometry(OLD_RECT, NEW_RECT, LAYOUT.maxLabelWidth, 0.5)
  assert.ok(Math.abs(mid.centerX - 128.75) < EPS)
  assert.ok(Math.abs(mid.width - (62.5 + 26.25)) < EPS)
  assert.ok(Math.abs(mid.height - (43 - 26.25 * 0.14)) < EPS)
  assert.ok(Math.abs(mid.left - (128.75 - mid.width / 2)) < EPS)
  assert.ok(Math.abs(mid.top - (24.5 - mid.height / 2)) < EPS)
  assert.ok(mid.height < 43, '正向 lag 拉伸时高度略压扁')

  // 负 lag（过冲回弹）时高度略高于目标高度
  const overshoot = sampleGeometry(OLD_RECT, NEW_RECT, LAYOUT.maxLabelWidth, 0.9)
  assert.ok(overshoot.lag < 0)
  assert.ok(overshoot.height > 43)
})

test('16 帧关键帧：transform 驱动、offset 线性、宽度不超过 maxLabelWidth+40', () => {
  assert.equal(LIQUID_FRAMES, 16)
  assert.equal(LIQUID_DURATION, 200)
  assert.equal(LIQUID_EASING, 'linear')
  assert.equal(LIQUID_RADIUS, 12)
  assert.equal(LIQUID_WIDTH_HEADROOM, 40)
  assert.equal(LIQUID_LAG_LIMIT, 84)
  assert.equal(GLIDE_DURATION, 100)

  const { indicator, clip, geometries } = sampleLiquidFrames({
    oldRect: OLD_RECT,
    newRect: NEW_RECT,
    ...LAYOUT,
  })
  assert.equal(indicator.length, 16)
  assert.equal(clip.length, 16)
  indicator.forEach((frame, i) => {
    assert.ok(Math.abs(frame.offset - i / 15) < EPS)
    assert.deepEqual(Object.keys(frame).sort(), ['offset', 'transform'])
    assert.match(frame.transform, /^translate\(-?[\d.]+px, -?[\d.]+px\) scale\([\d.]+, [\d.]+\)$/)
    assert.deepEqual(Object.keys(clip[i]).sort(), ['clipPath', 'offset'])
    assert.match(clip[i].clipPath, /^inset\([\d.]+px [\d.]+px [\d.]+px [\d.]+px round 12px\)$/)
  })
  assert.equal(indicator[0].offset, 0)
  assert.equal(indicator[15].offset, 1)
  // 静止盒 = 目标矩形：第 0 帧以目标宽高为基准缩放到旧矩形，第 15 帧 scale(1,1)
  assert.match(indicator[0].transform, /^translate\(3px, 3px\) scale\(0\.8125, 1\)$/)
  assert.match(indicator[15].transform, /^translate\(111px, 3px\) scale\(1, 1\)$/)
  assert.equal(clip[0].clipPath, clipPathFor(OLD_RECT, LAYOUT.boxWidth, LAYOUT.boxHeight))
  assert.equal(clip[15].clipPath, clipPathFor(NEW_RECT, LAYOUT.boxWidth, LAYOUT.boxHeight))

  const maxWidth = Math.max(...geometries.map((g) => g.width))
  assert.ok(maxWidth <= LAYOUT.maxLabelWidth + LIQUID_WIDTH_HEADROOM + EPS, '宽度上限 = 最宽标签 + 40')
  assert.ok(maxWidth > NEW_RECT.width + 20, '长距离切换有可见拉伸')
  // 负 lag 出现（回弹收拢到目标宽度之前会略窄于目标宽）
  assert.ok(Math.min(...geometries.map((g) => g.width)) < NEW_RECT.width)

  // 短距离（全部 → 越野）拉伸更小
  const short = sampleLiquidFrames({
    oldRect: OLD_RECT,
    newRect: { left: 57, top: 3, width: 52, height: 43 },
    ...LAYOUT,
  })
  assert.ok(Math.max(...short.geometries.map((g) => g.width)) < maxWidth)
})

test('clipPathFor：圆角矩形裁剪并夹紧在反色层边界内', () => {
  assert.equal(
    clipPathFor({ left: 3, top: 3, width: 52, height: 43 }, 178, 49),
    'inset(3px 123px 3px 3px round 12px)',
  )
  // 胶囊拉伸到容器外时不产生负 inset
  const clamped = clipPathFor({ left: -20, top: -5, width: 300, height: 100 }, 178, 49)
  assert.equal(clamped, 'inset(0px 0px 0px 0px round 12px)')
  const partial = clipPathFor({ left: -10, top: 4, width: 30, height: 40 }, 178, 49)
  assert.equal(partial, 'inset(4px 158px 5px 0px round 12px)')
  assert.doesNotMatch(clipPathFor({ left: -30, top: 2, width: 60, height: 30 }, 178, 49), /-/)
})

test('两套主题的反色文字对比度 ≥ 12:1，glide 薄片为 7% ink', () => {
  assert.ok(contrast('#FFFFFF', '#171717') >= 12, 'classic: #FFFFFF on #171717')
  assert.ok(contrast('#FBF8F1', '#14201A') >= 12, 'trail: #FBF8F1 on #14201A')
  // 薄片：7% ink（#17171712 = alpha 0x12/255 ≈ 7.06%）
  assert.ok(Math.abs(parseInt('12', 16) / 255 - 0.07) < 0.002)
})

test('样式层：仅作用于 .seg-liquid，包含双层指示器、媒体查询与降级规则', () => {
  const code = css.replace(/\/\*[\s\S]*?\*\//g, '')
  // 不出现裸 .seg / .seg-check / .seg-type 选择器，不影响赛事状态与后台
  assert.doesNotMatch(code, /\.seg(?!-liquid)/)
  assert.doesNotMatch(code, /\.seg-check|\.seg-type/)

  assert.match(code, /\.seg-liquid\s*\{[^}]*--nl-ink:\s*var\(--ink,\s*#171717\)/)
  assert.match(code, /\.seg-liquid\s*\{[^}]*position:\s*relative/)
  assert.match(code, /\.seg-liquid\s*\{[^}]*isolation:\s*isolate/)
  assert.match(code, /--nl-inverse:\s*var\(--surface/)

  // 层级：glide < indicator < 原按钮 < rubber-ink
  assert.match(code, /\.seg-liquid \.nav-glide\s*\{[^}]*z-index:\s*0/)
  assert.match(code, /\.seg-liquid \.nav-indicator\s*\{[^}]*z-index:\s*1/)
  assert.match(code, /\.seg-liquid\.seg-liquid > button\s*\{[^}]*position:\s*relative;[^}]*z-index:\s*2/)
  assert.match(code, /\.seg-liquid \.nav-rubber-ink\s*\{[^}]*z-index:\s*3/)

  // 圆角与超椭圆
  assert.match(code, /\.nav-glide\s*\{[^}]*border-radius:\s*12px;[^}]*corner-shape:\s*superellipse\(1\.6\)/)
  assert.match(code, /\.nav-indicator\s*\{[^}]*border-radius:\s*12px;[^}]*corner-shape:\s*superellipse\(1\.6\)/)
  assert.match(code, /\.nav-indicator\s*\{[^}]*opacity:\s*0/)
  assert.match(code, /\.nav-indicator\.is-ready\s*\{\s*opacity:\s*1/)
  assert.match(code, /\.nav-indicator\s*\{[^}]*transform-origin:\s*0 0/)
  assert.match(code, /\.nav-indicator\s*\{[^}]*background:\s*var\(--nl-ink\)/)

  // 薄片：7% ink，带 #17171712 回退
  assert.match(code, /\.nav-glide\s*\{[^}]*opacity:\s*0/)
  assert.match(code, /background:\s*#17171712;/)
  assert.match(code, /background:\s*color-mix\(in srgb, var\(--nl-ink\) 7%, transparent\)/)
  assert.match(code, /\.nav-rubber-ink\s*\{[^}]*color:\s*var\(--nl-inverse\)/)
  assert.match(code, /clip-path:\s*inset\(/)

  // 激活标签：透明、无边框、无阴影、muted 文字色
  assert.match(code, /:root \.seg-liquid\.seg-liquid > button\.on\s*\{[^}]*background:\s*transparent/)
  assert.match(code, /:root \.seg-liquid\.seg-liquid > button\.on\s*\{[^}]*border:\s*0/)
  assert.match(code, /:root \.seg-liquid\.seg-liquid > button\.on\s*\{[^}]*box-shadow:\s*none/)
  assert.match(code, /:root \.seg-liquid\.seg-liquid > button\.on\s*\{[^}]*color:\s*var\(--dim\)/)

  // 悬停薄片的过渡只挂在 hover + fine + no-preference 媒体查询内
  assert.match(code, /@media \(hover: hover\) and \(pointer: fine\) and \(prefers-reduced-motion: no-preference\)\s*\{[\s\S]*?\.nav-glide\s*\{[\s\S]*?transition:[\s\S]*?transform 100ms cubic-bezier\(\.23, 1, \.32, 1\)[\s\S]*?opacity 80ms/)
  assert.match(code, /@media \(forced-colors: active\)\s*\{[\s\S]*?\.nav-glide\s*\{[\s\S]*?display:\s*none/)
  assert.match(code, /@media \(prefers-reduced-motion: reduce\)\s*\{[\s\S]*?transition:\s*none !important/)
  assert.match(code, /@media \(prefers-reduced-motion: no-preference\)\s*\{[\s\S]*?button\.on:active\s*\{[^}]*transform:\s*scale\(0\.96\)/)
  assert.match(code, /button\.on:active\s*\{[^}]*transition:\s*transform 100ms cubic-bezier\(\.23, 1, \.32, 1\)/)
  assert.match(code, /:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--focus-color\);[^}]*outline-offset:\s*2px/)
  // 测量时忽略按压缩放
  assert.match(code, /\[data-measuring\] > button\s*\{[^}]*transform:\s*none !important/)
})

test('RaceList：保留语义与对勾源码，注入 3 个装饰层并接入 hook', () => {
  assert.match(raceList, /import \{ useLiquidSeg \} from '\.\.\/hooks\/useLiquidSeg'/)
  assert.match(raceList, /const segRef = useLiquidSeg\(type\)/)
  assert.match(
    raceList,
    /<div className="seg seg-liquid" role="group" aria-label="赛事类型" ref=\{segRef\}>/,
  )
  // 原有可访问性源码原文（publicUxA11y P1-3 继续成立）
  assert.match(raceList, /aria-pressed=\{type === value\}/)
  assert.match(raceList, /\{type === value && <IconCheck size=\{12\} aria-hidden="true" \/>\}/)
  assert.doesNotMatch(raceList, /aria-current/)
  // 装饰层在控件内部、aria-hidden、顺序固定
  const segStart = raceList.indexOf('className="seg seg-liquid"')
  const segEnd = raceList.indexOf('className="fdiv"', segStart)
  const block = raceList.slice(segStart, segEnd)
  assert.match(block, /<span className="nav-glide" aria-hidden="true" \/>/)
  assert.match(block, /<span className="nav-indicator" aria-hidden="true" \/>/)
  assert.match(block, /<span className="nav-rubber-ink" aria-hidden="true" \/>/)
  assert.ok(block.indexOf('nav-glide') < block.indexOf('nav-indicator'))
  assert.ok(block.indexOf('nav-indicator') < block.indexOf('nav-rubber-ink'))
  // 同页赛事状态筛选保持原样
  assert.match(raceList, /<div className="seg seg-check" role="group" aria-label="赛事状态">/)
})

test('useLiquidSeg：WAAPI 16 帧、反色克隆、媒体查询与淡入/降级', () => {
  assert.match(motion, /export const LIQUID_FRAMES = 16/)
  assert.match(motion, /export const LIQUID_DURATION = 200/)
  assert.match(motion, /export const LIQUID_EASING = 'linear'/)

  assert.match(hook, /\(hover: hover\) and \(pointer: fine\)/)
  assert.match(hook, /\(prefers-reduced-motion: reduce\)/)
  assert.match(hook, /\(forced-colors: active\)/)
  assert.match(hook, /matchMedia\(/)
  assert.match(hook, /new ResizeObserver/)
  assert.match(hook, /fonts\.ready/)
  assert.match(hook, /addEventListener\('resize', realign\)/)

  // WAAPI：两个层同步动画，时长/缓动/填充符合约定
  assert.match(hook, /indicator\.animate\(frames\.indicator, options\)/)
  assert.match(hook, /ink\.animate\(frames\.clip, options\)/)
  assert.match(hook, /duration: LIQUID_DURATION/)
  assert.match(hook, /easing: LIQUID_EASING/)
  assert.match(hook, /iterations: 1/)
  assert.match(hook, /fill: 'none'/)

  // 反色层克隆与不可聚焦
  assert.match(hook, /cloneNode\(true\)/)
  assert.match(hook, /clone\.tabIndex = -1/)
  assert.match(hook, /ink\.inert = true/)
  assert.match(hook, /setAttribute\('aria-hidden', 'true'\)/)
  assert.match(hook, /clone\.removeAttribute\('aria-pressed'\)/)

  // 中断：从指示器当前视觉矩形重新起算
  assert.match(hook, /oldRect = visualRect\(layout\)/)
  assert.match(hook, /indicator\.getBoundingClientRect\(\)/)
  assert.match(hook, /cancelAnims\(\)/)

  // 降级与入口
  assert.match(hook, /!prefersReducedMotion\(\)/)
  assert.ok(main.indexOf("import './theme.css'") < main.indexOf("import './liquidSeg.css'"))
  assert.doesNotMatch(adminMain, /liquidSeg/)
})
