// 装备管理数据层：常量、表单校验/payload、展示、下拉共用纯函数与接口路径契约。
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  GEAR_API,
  GEAR_BRANDS,
  GEAR_CATEGORIES,
  GEAR_CATEGORY_MAP,
  GEAR_LIMITS,
  GEAR_PHOTO_API,
  GEAR_PHOTO_MAX_BYTES,
  GEAR_PHOTO_TYPES,
  GEAR_STATUSES,
  WEAR_STATES,
  activeGearOptions,
  createGear,
  deleteGear,
  emptyGearForm,
  filterGear,
  formatGearKm,
  formatGearPercent,
  formatUsageKm,
  gearCategoryMeta,
  gearDisplayName,
  gearFormFromRecord,
  gearItemsFrom,
  gearNameForRecord,
  gearPayload,
  gearPhotoUrl,
  gearRecordPayload,
  gearSelectOptions,
  gearSelectValue,
  gearStatusMeta,
  getGearChecklist,
  getGearUsage,
  listGear,
  saveGearChecklist,
  sortUsageItems,
  updateGear,
  uploadGearPhotoFile,
  validateGearForm,
  wearStateLabel,
  wearStateTone,
} from '../src/data/gear.js'

function mockFetch(handler) {
  const calls = []
  const original = globalThis.fetch
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url, method: init.method || 'GET', body: init.body ? JSON.parse(init.body) : undefined })
    return handler(url, init, calls.length - 1)
  }
  return {
    calls,
    restore() { globalThis.fetch = original },
  }
}

function jsonResponse(data, { status = 200, ok = true } = {}) {
  return {
    ok,
    status,
    headers: { get: () => 'application/json' },
    json: async () => data,
  }
}

test('常量：7 类装备、状态、限制与磨损状态标签', () => {
  assert.deepEqual(GEAR_CATEGORIES.map((item) => item.value), ['running_shoe', 'trail_shoe', 'pack', 'headlamp', 'poles', 'apparel', 'other'])
  assert.deepEqual(GEAR_CATEGORIES.map((item) => item.label), ['跑鞋', '越野鞋', '背包', '头灯', '登山杖', '服装', '其他'])
  for (const item of GEAR_CATEGORIES) assert.ok(item.tone)
  assert.equal(GEAR_CATEGORY_MAP.pack.label, '背包')
  assert.deepEqual(GEAR_STATUSES.map((item) => [item.value, item.label]), [['active', '在用'], ['retired', '退役']])
  assert.deepEqual(GEAR_LIMITS, {
    name: 80,
    brand: 60,
    model: 60,
    notes: 500,
    priceMax: 99999999.99,
    lifespanKmMax: 999999.99,
    lifespanElevationMMax: 2147483647,
  })
  assert.deepEqual(WEAR_STATES.map((item) => [item.value, item.label]), [
    ['ok', '状态正常'],
    ['near', '接近更换'],
    ['replace', '建议更换'],
    ['unknown', '未设阈值'],
  ])
  assert.equal(wearStateLabel('near'), '接近更换')
  assert.equal(wearStateLabel('replace'), '建议更换')
  assert.equal(wearStateLabel('ok'), '状态正常')
  assert.equal(wearStateLabel('unknown'), '未设阈值')
  assert.equal(wearStateLabel('weird'), '未设阈值')
  assert.equal(wearStateTone('near'), 'a')
  assert.equal(wearStateTone('replace'), 'r')
  assert.equal(wearStateTone('ok'), 'g')
  assert.equal(wearStateTone('unknown'), 's')
  assert.equal(gearCategoryMeta('nope').label, 'nope')
  assert.equal(gearCategoryMeta('nope').tone, 's')
  assert.equal(gearStatusMeta('retired').label, '退役')
  assert.equal(gearStatusMeta('active').tone, 'g')
  assert.equal(gearStatusMeta('weird').label, 'weird')
  assert.equal(gearStatusMeta('weird').tone, 's')
  assert.equal(gearStatusMeta('').label, '未知状态')
  assert.equal(gearStatusMeta('').tone, 's')
})

test('emptyGearForm / gearFormFromRecord：数值与空值回填一致', () => {
  assert.deepEqual(emptyGearForm(), {
    name: '',
    brand: '',
    model: '',
    category: '',
    purchaseDate: '',
    priceCny: '',
    lifespanKm: '',
    lifespanElevationM: '',
    status: 'active',
    notes: '',
    photoKey: '',
  })
  const photoKey = 'photos/11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222.png'
  const form = gearFormFromRecord({
    name: 'Vaporfly 3', brand: 'Nike', model: 'VF3', category: 'running_shoe',
    purchaseDate: '2026-03-01', priceCny: 0, lifespanKm: 600.5, lifespanElevationM: 12000,
    status: 'retired', notes: '比赛用', photoKey,
  })
  assert.deepEqual(form, {
    name: 'Vaporfly 3', brand: 'Nike', model: 'VF3', category: 'running_shoe',
    purchaseDate: '2026-03-01', priceCny: 0, lifespanKm: 600.5, lifespanElevationM: 12000,
    status: 'retired', notes: '比赛用', photoKey,
  })
  const empty = gearFormFromRecord({ category: 'bad', status: 'bad' })
  assert.equal(empty.category, '')
  assert.equal(empty.status, 'active')
  assert.equal(empty.name, '')
  assert.equal(empty.purchaseDate, '')
  assert.equal(empty.photoKey, '')
})

test('validateGearForm：错误文案与后端 422 口径一致', () => {
  const valid = {
    ...emptyGearForm(),
    name: 'Vaporfly 3',
    category: 'running_shoe',
    purchaseDate: '2026-03-01',
    priceCny: '1299.50',
    lifespanKm: '600.25',
    lifespanElevationM: '12000',
    notes: '备注',
  }
  assert.deepEqual(validateGearForm(valid), {})

  assert.equal(validateGearForm({ ...valid, name: '   ' }).name, '请填写装备名称。')
  assert.equal(validateGearForm({ ...valid, name: 'x'.repeat(81) }).name, '装备名称不能超过 80 个字符。')
  assert.equal(validateGearForm({ ...valid, brand: 'x'.repeat(61) }).brand, '品牌不能超过 60 个字符。')
  assert.equal(validateGearForm({ ...valid, model: 'x'.repeat(61) }).model, '型号不能超过 60 个字符。')
  assert.equal(validateGearForm({ ...valid, category: '' }).category, '装备类别无效。')
  assert.equal(validateGearForm({ ...valid, category: 'bike' }).category, '装备类别无效。')
  assert.equal(validateGearForm({ ...valid, purchaseDate: '2026-02-30' }).purchaseDate, '购入日期格式应为 YYYY-MM-DD 且为合法日期。')
  assert.equal(validateGearForm({ ...valid, purchaseDate: '2026-3-1' }).purchaseDate, '购入日期格式应为 YYYY-MM-DD 且为合法日期。')
  assert.equal(validateGearForm({ ...valid, purchaseDate: '' }).purchaseDate, undefined)
  assert.equal(validateGearForm({ ...valid, priceCny: '-1' }).priceCny, '价格应为非负数字（最多两位小数）。')
  assert.equal(validateGearForm({ ...valid, priceCny: '12.345' }).priceCny, '价格应为非负数字（最多两位小数）。')
  assert.equal(validateGearForm({ ...valid, priceCny: 'abc' }).priceCny, '价格应为非负数字（最多两位小数）。')
  assert.equal(validateGearForm({ ...valid, priceCny: '100000000' }).priceCny, '价格应为非负数字（最多两位小数）。')
  assert.equal(validateGearForm({ ...valid, priceCny: '0' }).priceCny, undefined)
  assert.equal(validateGearForm({ ...valid, lifespanKm: '0' }).lifespanKm, '寿命里程应为大于 0 的数字（最多两位小数）。')
  assert.equal(validateGearForm({ ...valid, lifespanKm: '1.234' }).lifespanKm, '寿命里程应为大于 0 的数字（最多两位小数）。')
  assert.equal(validateGearForm({ ...valid, lifespanKm: '1000000' }).lifespanKm, '寿命里程应为大于 0 的数字（最多两位小数）。')
  assert.equal(validateGearForm({ ...valid, lifespanKm: '0.5' }).lifespanKm, undefined)
  assert.equal(validateGearForm({ ...valid, lifespanElevationM: '0' }).lifespanElevationM, '寿命爬升应为大于 0 的整数。')
  assert.equal(validateGearForm({ ...valid, lifespanElevationM: '12.5' }).lifespanElevationM, '寿命爬升应为大于 0 的整数。')
  assert.equal(validateGearForm({ ...valid, lifespanElevationM: '2147483648' }).lifespanElevationM, '寿命爬升应为大于 0 的整数。')
  assert.equal(validateGearForm({ ...valid, lifespanElevationM: '2147483647' }).lifespanElevationM, undefined)
  assert.equal(validateGearForm({ ...valid, notes: 'x'.repeat(501) }).notes, '备注不能超过 500 个字符。')
  assert.equal(validateGearForm({ ...valid, status: 'lost' }).status, '装备状态无效。')
  assert.equal(validateGearForm({ ...valid, notes: ' ' }).notes, undefined)
})

test('gearPayload：trim 文本、空串转 null、数值转换，编辑可全量覆盖', () => {
  const form = {
    ...emptyGearForm(),
    name: '  Vaporfly 3 ',
    brand: ' Nike ',
    model: ' VF3 ',
    category: 'running_shoe',
    purchaseDate: ' 2026-03-01 ',
    priceCny: ' 1299.50 ',
    lifespanKm: '',
    lifespanElevationM: '12000',
    status: 'active',
    notes: ' 比赛用 ',
  }
  assert.deepEqual(gearPayload(form), {
    name: 'Vaporfly 3',
    brand: 'Nike',
    model: 'VF3',
    category: 'running_shoe',
    purchaseDate: '2026-03-01',
    priceCny: 1299.5,
    lifespanKm: null,
    lifespanElevationM: 12000,
    status: 'active',
    notes: '比赛用',
    photoKey: '',
  })
  const empty = emptyGearForm()
  const payload = gearPayload({ ...empty, name: 'A', category: 'other' })
  assert.equal(payload.purchaseDate, null)
  assert.equal(payload.priceCny, null)
  assert.equal(payload.lifespanKm, null)
  assert.equal(payload.lifespanElevationM, null)
  assert.equal(payload.status, 'active')
  assert.equal(payload.brand, '')
  assert.equal(payload.photoKey, '')
  // 兼容未包含 photoKey 的旧调用方表单对象：不额外注入空字段。
  assert.equal('photoKey' in gearPayload({ name: 'A', category: 'other' }), false)

  const record = {
    id: '5', name: 'Pegasus', brand: 'Nike', model: '40', category: 'running_shoe',
    purchaseDate: '2025-01-02', priceCny: 699, lifespanKm: 800, lifespanElevationM: null,
    status: 'active', notes: '',
  }
  assert.deepEqual(gearRecordPayload(record, { status: 'retired' }), {
    name: 'Pegasus',
    brand: 'Nike',
    model: '40',
    category: 'running_shoe',
    purchaseDate: '2025-01-02',
    priceCny: 699,
    lifespanKm: 800,
    lifespanElevationM: null,
    status: 'retired',
    notes: '',
    photoKey: '',
  })
})

test('装备照片：品牌列表、URL 规则与上传校验/错误格式', async () => {
  assert.ok(GEAR_BRANDS.includes('Nike'))
  assert.ok(GEAR_BRANDS.includes('HOKA'))
  assert.ok(GEAR_BRANDS.includes('Salomon'))
  assert.equal(new Set(GEAR_BRANDS).size, GEAR_BRANDS.length)
  assert.equal(GEAR_PHOTO_MAX_BYTES, 8 * 1024 * 1024)
  assert.deepEqual(GEAR_PHOTO_TYPES, ['image/png', 'image/jpeg', 'image/webp', 'image/gif'])
  const key = 'photos/11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222.png'
  assert.equal(GEAR_PHOTO_API, '/api/v1/gear-photos')
  assert.equal(gearPhotoUrl(key), '/api/v1/gear-photos/11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222.png')
  assert.equal(gearPhotoUrl(''), '')
  assert.equal(gearPhotoUrl('javascript:alert(1)'), '')
  assert.equal(gearPhotoUrl('photos/../secret.png'), '')

  const originalFetch = globalThis.fetch
  const calls = []
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init })
    const name = init?.body?.get?.('photo')?.name
    if (name === 'fail.png') {
      return new Response(JSON.stringify({ error: '图片存储服务未配置，暂时无法上传。' }), {
        status: 503, headers: { 'Content-Type': 'application/json' },
      })
    }
    return new Response(JSON.stringify({ photoKey: key, photoUrl: gearPhotoUrl(key) }), {
      status: 200, headers: { 'Content-Type': 'application/json' },
    })
  }
  try {
    await assert.rejects(uploadGearPhotoFile(null), /照片未上传。未选择文件。请重新选择要上传的图片。/)
    await assert.rejects(
      uploadGearPhotoFile(new File(['x'], 'a.txt', { type: 'text/plain' })),
      /照片未上传。仅支持 PNG、JPG、WebP 或 GIF 格式。请换一张支持的图片后重试。/,
    )
    await assert.rejects(
      uploadGearPhotoFile({ type: 'image/png', size: GEAR_PHOTO_MAX_BYTES + 1 }),
      /照片未上传。文件超过 8 MB。请压缩图片或换一张更小的图片。/,
    )
    assert.equal(calls.length, 0)
    const file = new File(['png-bytes'], 'shoe.png', { type: 'image/png' })
    const uploaded = await uploadGearPhotoFile(file)
    assert.equal(calls.length, 1)
    assert.equal(calls[0].url, '/api/v1/gear-photos')
    assert.equal(calls[0].init.method, 'POST')
    assert.equal(calls[0].init.credentials, 'same-origin')
    assert.equal(calls[0].init.body.get('photo').name, 'shoe.png')
    assert.deepEqual(uploaded, { photoKey: key, photoUrl: gearPhotoUrl(key) })
    await assert.rejects(
      uploadGearPhotoFile(new File(['x'], 'fail.png', { type: 'image/png' })),
      /照片上传失败。图片存储服务未配置，暂时无法上传。请稍后重试。/,
    )
    globalThis.fetch = async () => { throw new TypeError('network down') }
    await assert.rejects(
      uploadGearPhotoFile(file),
      /照片上传失败。网络连接异常。请检查网络后重试。/,
    )
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('gearDisplayName：品牌/型号去重后与 name 组合，空值跳过', () => {
  assert.equal(gearDisplayName({ name: 'Vaporfly 3', brand: 'Nike', model: 'Vaporfly 3' }), 'Nike Vaporfly 3')
  assert.equal(gearDisplayName({ name: 'Nike Vaporfly 3', brand: 'Nike', model: 'Vaporfly 3' }), 'Nike Vaporfly 3')
  assert.equal(gearDisplayName({ name: 'Pegasus', brand: 'Nike', model: 'Pegasus 40' }), 'Nike Pegasus 40 Pegasus')
  assert.equal(gearDisplayName({ name: '头灯', brand: '', model: '' }), '头灯')
  assert.equal(gearDisplayName({ name: '', brand: 'Petzl', model: 'Actik' }), 'Petzl Actik')
  assert.equal(gearDisplayName({ name: '', brand: 'Nike', model: 'nike' }), 'Nike')
  assert.equal(gearDisplayName({ name: '', brand: '', model: '' }), '未命名装备')
  assert.equal(gearDisplayName({ name: '  ', brand: ' X ', model: '' }), 'X')
})

test('展示格式：里程 1-2 位小数；null 百分比不显示', () => {
  assert.equal(formatGearKm(0), '0.0')
  assert.equal(formatGearKm(12), '12.0')
  assert.equal(formatGearKm(123.45), '123.45')
  assert.equal(formatGearKm(123.456), '123.46')
  assert.equal(formatGearKm('12.5'), '12.50')
  assert.equal(formatGearKm(null), '0.0')
  assert.equal(formatUsageKm(123.45), '123.45 km')
  assert.equal(formatGearPercent(20.6), '20.6%')
  assert.equal(formatGearPercent(100), '100.0%')
  assert.equal(formatGearPercent(125.44), '125.4%')
  assert.equal(formatGearPercent(0), '0.0%')
  assert.equal(formatGearPercent(null), '')
  assert.equal(formatGearPercent(undefined), '')
  assert.equal(formatGearPercent(''), '')
})

test('列表筛选、明细排序与装备下拉共用函数', () => {
  const items = [
    { id: '1', name: 'A', category: 'running_shoe', status: 'active' },
    { id: '2', name: 'B', category: 'pack', status: 'active' },
    { id: '3', name: 'C', category: 'running_shoe', status: 'retired' },
  ]
  assert.deepEqual(filterGear(items, { category: 'all', status: 'active' }).primary.map((g) => g.id), ['1', '2'])
  assert.deepEqual(filterGear(items, { category: 'all', status: 'active' }).retired, [])
  const all = filterGear(items, { category: 'all', status: 'all' })
  assert.deepEqual(all.primary.map((g) => g.id), ['1', '2'])
  assert.deepEqual(all.retired.map((g) => g.id), ['3'])
  assert.deepEqual(filterGear(items, { category: 'running_shoe', status: 'retired' }).primary.map((g) => g.id), ['3'])
  assert.deepEqual(filterGear(items, { category: 'headlamp', status: 'all' }).primary, [])
  assert.deepEqual(gearItemsFrom(items), items)
  assert.deepEqual(gearItemsFrom({ items }), items)
  assert.deepEqual(gearItemsFrom(null), [])

  const sorted = sortUsageItems([
    { id: '1', date: '2026-05-01', kind: 'training' },
    { id: '3', date: '2026-05-03', kind: 'result' },
    { id: '2', date: '2026-05-03', kind: 'training' },
  ])
  assert.deepEqual(sorted.map((item) => item.id), ['3', '2', '1'])

  assert.deepEqual(activeGearOptions(items), [
    { value: '1', label: 'A' },
    { value: '2', label: 'B' },
  ])
  assert.equal(gearSelectValue({ gearId: '12' }), '12')
  assert.equal(gearSelectValue({ gearId: 12 }), '12')
  assert.equal(gearSelectValue({ gearId: null }), '')
  assert.equal(gearSelectValue({ gearName: '仅名称' }), '')
  assert.equal(gearSelectValue(null), '')

  const selectOptions = gearSelectOptions(items, { currentGearId: '3' })
  assert.deepEqual(selectOptions.map((option) => option.value), ['', '1', '2', '3'])
  assert.equal(selectOptions[0].label, '不关联装备')
  assert.equal(selectOptions[3].label, 'C（已退役）')
  assert.equal(selectOptions[3].disabled, true)
  assert.equal(selectOptions.some((option, index) => index < 3 && option.disabled), false)

  const missing = gearSelectOptions(items, { currentGearId: '99', currentGearName: '旧装备' })
  assert.equal(missing.at(-1).label, '旧装备（已退役或不可用）')
  assert.equal(missing.at(-1).disabled, true)
  assert.equal(gearSelectOptions(items, { currentGearId: '99' }).at(-1).label, '当前关联装备（#99，已退役或不可用）')
  assert.equal(gearSelectOptions(items, { currentGearId: '1' }).length, 3)

  // 加载中：无当前关联时占位禁选；有当前关联时保留名称且禁选
  assert.deepEqual(gearSelectOptions([], { loading: true }), [{ value: '', label: '正在加载装备…', disabled: true }])
  assert.deepEqual(gearSelectOptions(items, { currentGearId: '2', currentGearName: '旧鞋', loading: true }), [
    { value: '2', label: '旧鞋', disabled: true },
  ])
  assert.deepEqual(gearSelectOptions([], { currentGearId: '9', loading: true }), [
    { value: '9', label: '当前关联装备', disabled: true },
  ])

  // 列表加载失败（listLoaded=false）：当前关联只保留名称，不误标已退役/不可用
  const unavailable = gearSelectOptions([], { currentGearId: '9', currentGearName: '旧鞋', listLoaded: false })
  assert.deepEqual(unavailable, [
    { value: '', label: '不关联装备' },
    { value: '9', label: '旧鞋', disabled: true },
  ])
  const unavailableNoName = gearSelectOptions([], { currentGearId: '9', listLoaded: false })
  assert.deepEqual(unavailableNoName.at(-1), { value: '9', label: '当前关联装备', disabled: true })

  assert.equal(gearNameForRecord({ gearId: '1', gearName: 'Server Name' }, items), 'Server Name')
  assert.equal(gearNameForRecord({ gearId: '2' }, items), 'B')
  assert.equal(gearNameForRecord({ gearId: '3' }, items), 'C')
  assert.equal(gearNameForRecord({ gearId: null, gearName: '仅名称' }, items), '仅名称')
  assert.equal(gearNameForRecord({ gearId: '99' }, items), '')
})

test('接口路径、方法与错误透传（status=422）', async () => {
  const mock = mockFetch((url, init, index) => {
    if (index === 5) return jsonResponse({ error: '装备不存在或不可用。' }, { status: 422, ok: false })
    return jsonResponse({ ok: true })
  })
  try {
    assert.equal(GEAR_API, 'gear')
    await listGear()
    await listGear({ status: 'active', category: 'running_shoe' })
    await createGear({ name: 'A' })
    await updateGear('12', { name: 'B' })
    await deleteGear('12')
    await assert.rejects(() => getGearUsage('12'), (error) => {
      assert.equal(error.message, '装备不存在或不可用。')
      assert.equal(error.status, 422)
      return true
    })
    await getGearChecklist('race 1', '50K 组')
    await saveGearChecklist({ raceId: 'race 1', group: '50K 组', item: '冲锋衣', checked: true })

    assert.deepEqual(mock.calls.map((call) => [call.method, call.url]), [
      ['GET', '/api/v1/gear'],
      ['GET', '/api/v1/gear?status=active&category=running_shoe'],
      ['POST', '/api/v1/gear'],
      ['PUT', '/api/v1/gear/12'],
      ['DELETE', '/api/v1/gear/12'],
      ['GET', '/api/v1/gear/12/usage'],
      ['GET', '/api/v1/gear/checklist?raceId=race+1&group=50K+%E7%BB%84'],
      ['PUT', '/api/v1/gear/checklist'],
    ])
    assert.deepEqual(mock.calls[3].body, { name: 'B' })
    assert.deepEqual(mock.calls[7].body, { raceId: 'race 1', group: '50K 组', item: '冲锋衣', checked: true })
  } finally {
    mock.restore()
  }
})
