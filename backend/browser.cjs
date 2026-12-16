const { chromium } = require('playwright-core')
const assert = require('node:assert/strict')
const { spawn } = require('node:child_process')
const { once } = require('node:events')
;(async () => {
  const database = await (await import('./fixture.mjs')).fixture(true)
  const server = spawn(
    process.execPath,
    [require('node:path').join(__dirname, 'server.mjs')],
    {
      env: { ...database.env, PORT: 18788 },
      windowsHide: true,
    },
  )
  server.stderr.pipe(process.stderr)
  let b
  try {
    await Promise.race([once(server.stdout, 'data'), once(server, 'exit').then(() => { throw Error('Server startup failed') })])
    b = await chromium.launch({ channel: 'msedge' })
    const page = await b.newPage()
    const errors = []
    page.on('pageerror', (e) => {
      errors.push(e.message)
      console.log(e.message)
    })
    page.on('response', (r) => {
      if (r.url().includes('/api/'))
        console.log(r.request().method(), r.status(), r.url().split('/v1')[1])
    })
    await page.route('https://**', (r) => r.abort())
    page.setDefaultTimeout(3800)
    const url = 'http://127.0.0.1:18788'
    const click = (t) => page.getByText(t, { exact: true }).first().click()
    const input = (k) => page.locator('[name="' + k + '"]')
    await page.goto(url)
    await page.waitForSelector('.card')
    assert.equal(await page.locator('.card').count(), 5)
    await page.locator('.seg-check input:checked').uncheck()
    assert.equal(await page.locator('.card').count(), 10)
    await page.locator('.card h3 a').first().click()
    await page.waitForSelector('.hero-card')
    assert.equal(
      await page.locator('a[href*="admin"],a[href="/data"]').count(),
      0,
    )
    await page.goto(url + '/admin/')
    const pwd = crypto.randomUUID()
    await input('username').fill('test')
    await input('password').fill(pwd)
    await input('confirm').fill(pwd)
    await click('创建并登录')
    await click('退出登录')
    await input('password').waitFor()
    await page.reload()
    await input('username').fill('test')
    await input('password').fill(pwd)
    await click('登录')
    await click('修改密码')
    const next = crypto.randomUUID()
    await input('currentPassword').fill(pwd)
    await input('newPassword').fill(next)
    await input('confirmation').fill('different')
    await click('保存新密码')
    await page.getByText('两次输入的新密码不一致。').waitFor()
    await input('confirmation').fill(next)
    await click('保存新密码')
    await page.getByText('密码已更新，请使用新密码登录。').waitFor()
    await input('username').fill('test')
    await input('password').fill(next)
    await click('登录')
    await click('手动录入赛事')
    await click('添加组别')
    await page.getByRole('button',{name:'报名方式',exact:true}).click()
    await click('抽签')
    const form = {
      name: '联调越野',
      location: '浙江 · 联调市',
      date: '2028-05-01',
      deadline: '2028-04-30T17:30',
      registerStart: '2028-02-01T08:10',
      certifier:'认证', guidance:'指导', host:'承办', operator:'运营', coOrganizer:'协办', titleSponsor:'冠名', partners:'伙伴',
      'group-0-capacity':'123', 'group-1-capacity':'321',
      expoVenue: '联调中心',
      'group-0-cutoff': '4.5',
      'group-0-startTime': '2028-05-01T06:30',
      'group-1-earlyBirdFee': '260',
      officialUrl: 'https://example.org/signup',
      note: '备注',
      'group-0-name': '入门',
      'group-1-name': '挑战',
      'group-0-distance': '18',
      'group-1-distance': '108',
      'group-1-fee': '320',
    }
    for (const [k, v] of Object.entries(form)) await input(k).fill(v)
    const summary = page.locator('.group-prices summary')
    assert.equal(await page.locator('.group-prices[open]').count(), 0)
    await summary.first().click()
    assert.equal(await input('group-1-teamFee').isVisible(), false)
    await input('group-0-teamFee').fill('0')
    await summary.first().click()
    assert.match(await summary.first().innerText(), /已填/)
    await summary.last().click()
    await input('group-1-specialFee').fill('12.5')
    await summary.last().click()
    await click('+ 添加其他积分')
    await input('group-0-extraPoints.0.name').fill('城市积分')
    await input('group-0-extraPoints.0.value').fill('0')
    await input('group-0-itraPoints').fill('0')
    await input('group-1-utmbPoints').fill('2')
    await click('保存赛事')
    const row = page.locator('tr').filter({ hasText: '联调越野' })
    await row.waitFor()
    const detail = await row.locator('a.record-link').getAttribute('href')
    await page.goto(url + detail)
    await page.waitForSelector('.race-head')
    const groups = await page.locator('.race').allInnerTexts()
    assert.match(groups[0], /起跑时间\s*2028-05-01 06:30/)
    assert.match(groups[1], /早鸟价\s*260 元\s*正常价\s*320 元/)
    assert.doesNotMatch(groups.join(' '), /名额/)
    await page.waitForSelector('.hero-card')
    assert.equal(
      await page.locator('a[target="_blank"]').first().getAttribute('href'),
      form.officialUrl,
    )
    await page.goto(url + '/admin/')
    await row.getByText('编辑').click()
    await input('name').waitFor()
    for (const [k, v] of Object.entries(form))
      assert.equal(await input(k).inputValue(), v, k)
    assert.equal(await page.getByRole('button',{name:'报名方式'}).innerText(),'抽签')
    assert.equal(await page.locator('.group-prices[open]').count(), 0)
    assert.equal(await summary.filter({ hasText: '已填' }).count(), 2)
    for (const [key, value] of Object.entries({
      '0-teamFee':'0', '1-teamFee':'', '1-specialFee':'12.5', '0-specialFee':'',
      '0-itraPoints':'0', '1-utmbPoints':'2', '1-itraPoints':'', '0-utmbPoints':'',
      '0-extraPoints.0.name':'城市积分', '0-extraPoints.0.value':'0',
    })) assert.equal(await input('group-' + key).inputValue(), value, key)
    await summary.first().click()
    await input('group-0-teamFee').fill('')
    await summary.first().click()
    assert.doesNotMatch(await summary.first().innerText(), /已填/)
    await click('删除此积分')
    await input('name').fill('联调越野更新')
    await click('保存赛事')
    await row.waitFor()
    await row.getByText('下架', { exact: true }).click()
    await row.getByText('恢复上架').waitFor()
    const id = page.url()
    await page.goto(url + '/?q=联调市')
    await page.waitForSelector('.empty-list')
    await page.goto(id)
    await row.getByText('恢复上架').click()
    await row.getByText('下架', { exact: true }).waitFor()
    await page.goto(url + '/?q=联调市')
    await page.waitForSelector('.card')
    await click('全部距离')
    await click('100 km 以上')
    await page.waitForTimeout(200)
    assert.equal(await page.locator('.card').count(), 1)
    await click('马拉松')
    await page.waitForSelector('.empty-list')
    await click('越野')
    await page.waitForSelector('.card')
    await page.setViewportSize({ width: 375, height: 812 })
    await page.locator('.card h3 a').first().click()
    await page.waitForSelector('.hero-card')
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    )
    assert.deepEqual(errors, [])
    console.log('PASS')
  } finally {
    server.kill()
    await database.close()
    if (b) await b.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
