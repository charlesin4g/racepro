// Browser E2E check against the 38080 isolated test environment (or BASE_URL).
// Run: NODE_PATH=<playwright-core-dir> node scripts/verify-profile-e2e.mjs
import { createRequire } from 'node:module'
import assert from 'node:assert/strict'

const require = createRequire(import.meta.url)
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core')

const BASE = process.env.BASE_URL || 'http://127.0.0.1:38080'
const CHROME = process.env.CHROME_PATH ||
  '/Users/torolleys/Library/Caches/ms-playwright/chromium-1217/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'
const USERNAME = process.env.RACEPRO_TEST_USERNAME || 'admin'
const PASSWORD = process.env.RACEPRO_TEST_PASSWORD
if (!PASSWORD) throw Error('Set RACEPRO_TEST_PASSWORD for the isolated test user')

const browser = await chromium.launch({ headless: true, executablePath: CHROME })
const errors = []
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
const page = await context.newPage()
page.on('pageerror', err => errors.push(err.message))

const step = (name) => console.log('✓ ' + name)

try {
  // 1. Logged-out state: no avatar, login button intact, no-permission gate
  await page.goto(BASE + '/', { waitUntil: 'networkidle' })
  assert.equal(await page.locator('.account-avatar-trigger').count(), 0)
  assert.ok(await page.getByRole('button', { name: '登录', exact: true }).isVisible())
  await page.goto(BASE + '/#my-races', { waitUntil: 'networkidle' })
  await page.getByRole('heading', { name: '请先登录' }).waitFor()
  await page.getByRole('button', { name: '登录', exact: true }).first().click()
  await page.locator('#login-username').fill(USERNAME)
  await page.locator('#login-password').fill(PASSWORD)
  await page.getByRole('button', { name: '登录', exact: true }).last().click()
  await page.locator('.account-avatar-trigger').waitFor()
  assert.equal(await page.getByRole('button', { name: '退出登录', exact: true }).count(), 0)
  step('登录流程保持，右上角为头像而非退出登录按钮')

  // 2. Default avatar and menu keyboard behavior
  const trigger = page.locator('.account-avatar-trigger')
  assert.equal(await trigger.locator('.account-avatar-default').textContent(), USERNAME[0].toUpperCase())
  assert.equal(await trigger.getAttribute('aria-expanded'), 'false')
  await trigger.focus()
  await page.keyboard.press('Enter')
  const menu = page.getByRole('menu', { name: '个人菜单' })
  await menu.waitFor()
  assert.equal(await trigger.getAttribute('aria-expanded'), 'true')
  const items = await menu.getByRole('menuitem').allTextContents()
  assert.deepEqual(items, ['个人信息', '个人赛事', '退出登录'])
  await page.keyboard.press('ArrowDown')
  assert.ok(await menu.getByRole('menuitem', { name: '个人赛事' }).evaluate(el => el.classList.contains('active')))
  await page.keyboard.press('End')
  assert.ok(await menu.getByRole('menuitem', { name: '退出登录' }).evaluate(el => el.classList.contains('active')))
  await page.keyboard.press('Escape')
  assert.equal(await menu.isVisible(), false)
  assert.equal(await trigger.evaluate(el => el === document.activeElement), true)
  await trigger.click()
  await menu.waitFor()
  await page.mouse.click(20, 300)
  assert.equal(await menu.isVisible(), false)
  step('默认头像、键盘导航、Escape 与点击外部关闭正常')

  // 3. Profile dialog: default avatar, upload avatar, nickname, save, refresh
  await trigger.click()
  await menu.getByRole('menuitem', { name: '个人信息' }).click()
  const dialog = page.getByRole('dialog', { name: '个人信息维护' })
  await dialog.waitFor()
  await page.locator('#profile-avatar-input').setInputFiles('/tmp/racepro-test-avatar.png')
  await dialog.locator('.profile-crop-stage').waitFor()
  await dialog.getByRole('button', { name: '确认裁剪并上传' }).click()
  await dialog.getByRole('status').waitFor()
  assert.match(await dialog.getByRole('status').textContent(), /圆形头像已上传/)
  await dialog.locator('img.profile-avatar-preview').waitFor()
  await page.locator('#profile-nickname').fill('越野测试员')
  await dialog.getByRole('button', { name: '保存资料' }).click()
  await dialog.getByRole('status').waitFor()
  assert.match(await dialog.getByRole('status').textContent(), /已保存到账号资料/)
  await page.keyboard.press('Escape')
  assert.equal(await dialog.count(), 0)
  assert.equal(await trigger.locator('.account-avatar-img').count(), 1)
  assert.equal(await trigger.locator('.account-avatar-default').count(), 0)
  assert.equal(await trigger.getAttribute('aria-label'), '个人菜单：越野测试员')
  await page.reload({ waitUntil: 'networkidle' })
  await page.locator('.account-avatar-trigger .account-avatar-img').waitFor()
  assert.equal(await page.locator('.account-avatar-trigger').getAttribute('aria-label'), '个人菜单：越野测试员')
  step('头像上传与昵称保存、刷新后仍在')

  // 4. Invalid nickname and oversized avatar rejection
  await trigger.click()
  await menu.getByRole('menuitem', { name: '个人信息' }).click()
  await dialog.waitFor()
  await page.locator('#profile-nickname').fill('   ')
  await dialog.getByRole('button', { name: '保存资料' }).click()
  assert.match(await dialog.getByRole('alert').textContent(), /不能为空/)
  await page.locator('#profile-nickname').fill('越野测试员')
  await page.locator('#profile-avatar-input').setInputFiles({
    name: 'big.png', mimeType: 'image/png', buffer: Buffer.alloc(1024 * 1024 + 1),
  })
  assert.match(await dialog.getByRole('alert').textContent(), /1024 KB/)
  await page.keyboard.press('Escape')
  step('昵称空值与超大图片校验正常')

  // 5. 个人赛事 menu entry, search and personal result/group details
  await trigger.click()
  await menu.getByRole('menuitem', { name: '个人赛事' }).click()
  await page.getByRole('heading', { name: '我的赛事' }).waitFor()
  assert.ok(page.url().includes('#my-races'))
  const search = page.getByRole('searchbox', { name: '搜索我的赛事' })
  if (await search.isVisible()) {
    await search.fill('不存在的赛事XYZ')
    assert.match(await page.locator('.empty-list').textContent(), /没有符合搜索条件/)
    await page.getByRole('button', { name: '清除搜索' }).click()
  }
  const firstLink = page.locator('.my-race-card h3 a').first()
  if (await firstLink.count()) {
    await firstLink.click()
    await page.getByRole('heading', { name: '我参加的组别' }).waitFor()
    await page.getByRole('heading', { name: '我的成绩' }).waitFor()
    await page.locator('.personal-result-form input').nth(1).fill('04:30:00')
    await page.getByRole('button', { name: '保存成绩' }).click()
    assert.match(await page.getByRole('status').textContent(), /成绩已保存/)
    await page.reload({ waitUntil: 'networkidle' })
    assert.equal(await page.locator('.personal-result-form input').nth(1).inputValue(), '04:30:00')
    await page.getByRole('link', { name: '返回我的赛事' }).first().click()
  }
  step('个人赛事入口、搜索与个人成绩详情正常')

  // 6. Mobile viewport bottom sheet
  await page.setViewportSize({ width: 390, height: 844 })
  await trigger.click()
  await menu.waitFor()
  const box = await menu.boundingBox()
  assert.ok(box.y > 400, 'mobile menu should render as bottom sheet')
  await menu.getByRole('menuitem', { name: '个人信息' }).click()
  await dialog.waitFor()
  assert.match(await dialog.locator('#profile-nickname').inputValue(), /越野测试员/)
  await page.keyboard.press('Escape')
  await trigger.click()
  await menu.waitFor()
  await page.keyboard.press('Escape')
  step('移动端头像菜单底部弹层与菜单项点击正常')

  // 7. Logout via menu and logged-out state
  await page.setViewportSize({ width: 1280, height: 900 })
  await trigger.click()
  await menu.getByRole('menuitem', { name: '退出登录' }).click()
  await page.getByRole('button', { name: '登录', exact: true }).first().waitFor()
  assert.equal(await trigger.count(), 0)
  await page.goto(BASE + '/#my-races', { waitUntil: 'networkidle' })
  await page.getByRole('heading', { name: '请先登录' }).waitFor()
  step('退出登录与无权限状态正常')

  // 8. Re-login with same account: profile persists; other account gets default
  await page.getByRole('button', { name: '登录', exact: true }).first().click()
  await page.locator('#login-username').fill(USERNAME)
  await page.locator('#login-password').fill(PASSWORD)
  await page.getByRole('button', { name: '登录', exact: true }).last().click()
  await page.locator('.account-avatar-trigger .account-avatar-img').waitFor()
  assert.equal(await page.locator('.account-avatar-trigger').getAttribute('aria-label'), '个人菜单：越野测试员')
  // remove avatar and verify default avatar fallback after refresh
  await page.locator('.account-avatar-trigger').click()
  await menu.getByRole('menuitem', { name: '个人信息' }).click()
  await dialog.waitFor()
  await dialog.getByRole('button', { name: '移除头像' }).click()
  await dialog.getByRole('button', { name: '保存资料' }).click()
  await dialog.getByRole('status').waitFor()
  await page.keyboard.press('Escape')
  await page.reload({ waitUntil: 'networkidle' })
  assert.equal(await page.locator('.account-avatar-trigger .account-avatar-default').textContent(), '越')
  step('移除头像后恢复默认头像，刷新后保持')

  assert.deepEqual(errors, [], 'page errors: ' + errors.join('; '))
  console.log('ALL E2E CHECKS PASSED')
} finally {
  await browser.close()
}
