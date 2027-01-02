// PC 顶栏吸顶：品牌栏在滚动时固定在视口顶部，内嵌 /admin 的管理端子头部不得覆盖品牌栏。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8')
const styles = read('src/styles.css')
const theme = read('src/theme.css')
const adminCss = read('admin/admin.css')
const adminApp = read('src/admin/AdminApp.jsx')
const layout = read('src/components/Layout.jsx')

test('品牌栏 header 以 sticky 吸顶，并预留低于弹窗/下拉的层级', () => {
  assert.match(styles, /^header \{\n  background: var\(--surface\);\n  border-bottom: 1px solid var\(--border\);\n  position: sticky;\n  top: 0;\n  z-index: var\(--z-header\);\n\}/m)
  assert.match(styles, /\.nav \{ height: 64px; display: flex; align-items: center; gap: 28px \}/)
  assert.match(styles, /--z-sticky: 10;[\s\S]*?--z-header: 20;[\s\S]*?--z-dropdown: 30;[\s\S]*?--z-account: 40;[\s\S]*?--z-scrim: 50;[\s\S]*?--z-dialog: 60;[\s\S]*?--z-toast: 70;/)
  assert.match(layout, /<header>\n      <div className="wrap nav">/)
})

test('吸顶顶栏带轻阴影分隔，山野日历主题使用同色系阴影', () => {
  assert.match(styles, /#root > header \{ box-shadow: [^}]+\}/)
  assert.match(theme, /\[data-theme="trail"\] #root > header \{ box-shadow: 0 10px 24px -18px rgba\(20, 32, 26, \.45\) \}/)
  // 仅作用于站点顶层顶栏，不影响抽屉/弹窗内部的 <header>
  assert.doesNotMatch(styles, /^header \{[^}]*box-shadow/m)
})

test('内嵌 /admin 的管理端子头部不吸顶，避免滚动后遮挡品牌栏', () => {
  assert.match(adminApp, /<header className=\{embedded \? 'admin-embedded-header' : undefined\}>/)
  assert.match(adminCss, /header\.admin-embedded-header \{\n  position: relative;\n  top: auto;\n  z-index: calc\(var\(--z-header\) - 1\);\n\}/)
  // 独立 /admin/ 入口没有品牌栏，顶部管理端栏仍沿用全局 sticky 规则
  assert.doesNotMatch(adminCss, /header\.admin-embedded-header \{[^}]*position: sticky/)
})

test('锚点与 focus 滚动偏移避开 65px 吸顶栏', () => {
  assert.match(styles, /html \{ scroll-padding-top: 80px \}/)
  assert.match(styles, /\[id\] \{ scroll-margin-top: 80px \}/)
})
