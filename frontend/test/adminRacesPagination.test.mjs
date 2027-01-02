import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  MAX_PAGE_SIZE,
  MIN_PAGE_SIZE,
  ROW_HEIGHT,
  TABLE_HEADER_HEIGHT,
  adminRacesPageUrl,
  clampPage,
  pageSizeForViewport,
  tableAreaMinHeight,
} from '../src/admin/racesPagination.js'

const maintenance = readFileSync(new URL('../admin/DataMaintenance.jsx', import.meta.url), 'utf8')

test('每页行数随视口高度自适应并限制在合理上下限', () => {
  assert.equal(pageSizeForViewport(0), MIN_PAGE_SIZE)
  assert.equal(pageSizeForViewport(-100), MIN_PAGE_SIZE)
  assert.equal(pageSizeForViewport(400), MIN_PAGE_SIZE)
  assert.equal(pageSizeForViewport(768), 11)
  assert.equal(pageSizeForViewport(1080), 18)
  assert.equal(pageSizeForViewport(1440), 26)
  assert.equal(pageSizeForViewport(3000), MAX_PAGE_SIZE)
  assert.equal(pageSizeForViewport(1080, 240), 13)
  assert.equal(pageSizeForViewport(Number.NaN), MIN_PAGE_SIZE)
})

test('表格区域按预留行数给出最小高度，避免加载与末页高度塌缩', () => {
  assert.equal(tableAreaMinHeight(0), TABLE_HEADER_HEIGHT)
  assert.equal(tableAreaMinHeight(-3), TABLE_HEADER_HEIGHT)
  assert.equal(tableAreaMinHeight('x'), TABLE_HEADER_HEIGHT)
  assert.equal(tableAreaMinHeight(11), TABLE_HEADER_HEIGHT + 11 * ROW_HEIGHT)
})

test('页码在筛选后收敛到合法范围', () => {
  assert.equal(clampPage(3, 25, 10), 3)
  assert.equal(clampPage(5, 25, 10), 3)
  assert.equal(clampPage(4, 0, 10), 1)
  assert.equal(clampPage(-1, 10, 10), 1)
  assert.equal(clampPage(2, 12, 10), 2)
})

test('只请求当页数据并携带筛选条件，不拉全量再切片', () => {
  assert.equal(adminRacesPageUrl({ page: 1, limit: 12 }),
    'admin/races?limit=12&offset=0')
  assert.equal(adminRacesPageUrl({ page: 3, limit: 18, q: ' 西青 ', type: 'marathon', status: 'closed' }),
    'admin/races?limit=18&offset=36&q=%E8%A5%BF%E9%9D%92&type=marathon&status=closed')
  assert.match(maintenance, /adminRacesPageUrl\(\{[\s\S]*?page,[\s\S]*?limit: pageLimit,[\s\S]*?q,[\s\S]*?type,[\s\S]*?status,[\s\S]*?reviewStatus,[\s\S]*?sourceType,[\s\S]*?quality,[\s\S]*?\}\)/)
  assert.match(maintenance, /request\(url, 'GET', undefined, controller\.signal\)/)
  assert.match(maintenance, /window\.addEventListener\('resize', onResize\)/)
  assert.doesNotMatch(maintenance, /<Resource path="admin\/races">/)
  assert.doesNotMatch(maintenance, /rows\.slice\(/)
})
