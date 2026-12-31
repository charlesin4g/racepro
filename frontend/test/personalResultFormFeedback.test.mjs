// 个人中心「个人成绩编辑表单」5 项设计反馈回归测试。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  emptyResultForm,
  payloadFromForm,
  resolveRaceType,
  resultFormFromRecord,
} from '../src/data/results.js'
import {
  officialStatsForGroup,
  parseOfficialDistanceKm,
  parseOfficialElevation,
} from '../src/data/raceOfficialStats.js'
import { buildResultInput } from '../../backend/results.mjs'

const detailSource = readFileSync(new URL('../src/pages/MyRaceDetail.jsx', import.meta.url), 'utf8')
const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8')
const formSection = detailSource.slice(detailSource.indexOf('function ResultForm'), detailSource.indexOf('function RaceResults'))
const resultsSection = detailSource.slice(detailSource.indexOf('function RaceResults'), detailSource.indexOf('function RacePhotos'))

// 黄山国际登山挑战赛的真实赛事详情口径（/api/v1/races/1f0735c6-...）。
const huangshanRace = {
  id: '1f0735c6-0a3c-4d4c-932b-551ed4bfcf52',
  type: 'trail',
  distance: '15.2 / 13.3 / 8.3 / 8.3',
  elevation: '+1730 / -225',
  groups: [
    { name: '光明顶竞速组', distance: '15.2', elevation: '+1730 / -225' },
    { name: '西海竞速组', distance: '13.3', elevation: '+1457 / -198' },
    { name: '松谷健身组（个人）', distance: '8.3', elevation: '+383 / -83' },
    { name: '松谷健身组（亲子）', distance: '8.3', elevation: '+383 / -83' },
  ],
}

test('反馈 1：编辑表单错误提示整行显示，宽窄屏均可折行', () => {
  assert.match(css, /\.personal-result-form \.field-error \{ grid-column: 1 \/ -1; white-space: normal;/)
  assert.match(css, /@media \(max-width: 480px\) \{\s*\.personal-result-form \.field-error \{ white-space: normal; line-height: 1\.5 \}/)
  assert.match(formSection, /\{formError && !hasFieldTimeError && <p id="result-form-error" tabIndex=\{-1\} className="field-error" role="alert">\{formError\}<\/p>\}/)
})

test('反馈 2：历史成绩缺少 raceType 时按当前赛事判定为越野赛，不再触发后端 422 误判', () => {
  // 后端 server.mjs resolveResultRaceType 在请求含 raceType 键时跳过 races.race_type 推断；
  // 旧客户端提交 raceType: null 会让明显是 trail 的赛事被判为非 trail。
  const legacyRecord = {
    id: '1',
    raceId: null,
    raceName: '派尼科技·2026年黄山国际登山挑战赛',
    raceType: null,
    netDistanceKm: '15.2',
    elevationGainM: '1730',
    elevationLossM: '225',
    gunTime: '02:40:00',
    netTime: '02:38:00',
  }
  const form = resultFormFromRecord(legacyRecord, { raceId: huangshanRace.id, raceType: huangshanRace.type })
  assert.equal(form.raceId, huangshanRace.id)
  assert.equal(form.raceType, 'trail')
  assert.equal(resolveRaceType(form, true, 'trail'), 'trail')

  const payload = payloadFromForm(form, true, 'trail')
  assert.equal(payload.raceType, 'trail')
  assert.equal(payload.netDistanceKm, 15.2)
  assert.equal(payload.elevationGainM, 1730)
  assert.equal(payload.elevationLossM, 225)

  // 模拟后端：若请求含 raceType 则返回 null（不查 races 表），否则查 races.race_type。
  const inferredRaceType = Object.hasOwn(payload, 'raceType') ? null : huangshanRace.type
  const input = buildResultInput(payload, {}, { raceType: inferredRaceType })
  assert.equal(input.raceType, 'trail')
  assert.equal(input.netDistanceKm, '15.2')
  assert.equal(input.elevationGainM, '1730')
  assert.equal(input.elevationLossM, '225')

  // 即使表单本身未带 raceType（例如刚打开编辑时 liveRace 尚未加载），isTrail 也能兜底为 trail。
  const bareForm = { ...emptyResultForm(), raceName: '黄山登山赛', netDistanceKm: '8.3' }
  assert.equal('raceType' in payloadFromForm(bareForm, true), true)
  assert.equal(payloadFromForm(bareForm, true).raceType, 'trail')
  // 路跑且无已知类型时省略 raceType，让后端按 raceId 查询 races.race_type。
  assert.equal('raceType' in payloadFromForm(bareForm, false), false)
  assert.equal(payloadFromForm(bareForm, false, 'marathon').raceType, 'marathon')
  assert.equal(resolveRaceType({ raceType: 'trail' }, false, 'marathon'), 'marathon')

  assert.match(resultsSection, /const raceTypeFallback = liveRace\?\.type \|\| item\.type \|\| ''/)
  assert.match(resultsSection, /resultFormFromRecord\(record, \{ raceId: item\.raceId, raceType: raceTypeFallback \}\)/)
  assert.match(resultsSection, /updateResult\(activeId\.current, submittedForm, isTrail, raceTypeFallback, payload\)/)
  assert.match(resultsSection, /createResult\(submittedForm, isTrail, raceTypeFallback\)/)
})

test('反馈 3：参赛组别为与查看成绩一致的整行大组件，保留下拉选择', () => {
  assert.match(formSection, /<div className="personal-result-group personal-result-group-field">/)
  assert.match(formSection, /<label htmlFor="result-group" className="personal-result-group-label">参赛组别<\/label>/)
  assert.match(formSection, /<Dropdown\s+id="result-group"/)
  assert.match(formSection, /options=\{\[\{ value: '', label: '请选择组别' \}, \.\.\.groupOptions\]\}/)
  assert.match(resultsSection, /officialStats: officialStatsForGroup\(liveRace, form\.groupName\)/)
  assert.match(css, /\.personal-result-group-field \{ grid-column: 1 \/ -1; display: flex; align-items: center;/)
  assert.match(css, /\.personal-result-form \.personal-result-group-dropdown/)
})

test('反馈 4：官方距离/爬升/下降解析与对比展示，缺数据时合理降级', () => {
  assert.deepEqual(parseOfficialElevation('+1730 / -225'), { gain: '1730', loss: '225' })
  assert.deepEqual(parseOfficialElevation('+1457 / -198'), { gain: '1457', loss: '198' })
  assert.deepEqual(parseOfficialElevation('累计爬升 1730 米，下降 225 米'), { gain: '1730', loss: '225' })
  assert.deepEqual(parseOfficialElevation('5200'), { gain: '5200', loss: '' })
  assert.deepEqual(parseOfficialElevation('待公布'), { gain: '', loss: '' })
  assert.equal(parseOfficialDistanceKm('15.2'), '15.2')
  assert.equal(parseOfficialDistanceKm('42.195 / 21.0975'), '42.195 / 21.0975')
  assert.equal(parseOfficialDistanceKm('越野跑'), '')

  assert.deepEqual(officialStatsForGroup(huangshanRace, '西海竞速组'), {
    distanceKm: '13.3',
    elevationGainM: '1457',
    elevationLossM: '198',
    groupName: '西海竞速组',
  })
  assert.deepEqual(officialStatsForGroup(huangshanRace, '光明顶竞速组'), {
    distanceKm: '15.2',
    elevationGainM: '1730',
    elevationLossM: '225',
    groupName: '光明顶竞速组',
  })
  assert.deepEqual(officialStatsForGroup(huangshanRace, ''), {
    distanceKm: '15.2 / 13.3 / 8.3 / 8.3',
    elevationGainM: '1730',
    elevationLossM: '225',
    groupName: '',
  })
  assert.deepEqual(officialStatsForGroup({ distance: '待公布', elevation: '待公布', groups: [] }, ''), {
    distanceKm: '',
    elevationGainM: '',
    elevationLossM: '',
    groupName: '',
  })
  assert.deepEqual(officialStatsForGroup(huangshanRace, '自定义组别'), {
    distanceKm: '',
    elevationGainM: '',
    elevationLossM: '',
    groupName: '',
  })

  assert.match(detailSource, /function OfficialHint\(\{ id, value, unit, groupName \}\)/)
  assert.match(detailSource, /if \(!value\) return null/)
  assert.match(formSection, /<OfficialHint id="result-net-distance-official" value=\{stats\.distanceKm\} unit="km" groupName=\{stats\.groupName\} \/>/)
  assert.match(formSection, /<OfficialHint id="result-elevation-gain-official" value=\{stats\.elevationGainM\} unit="m" groupName=\{stats\.groupName\} \/>/)
  assert.match(formSection, /<OfficialHint id="result-elevation-loss-official" value=\{stats\.elevationLossM\} unit="m" groupName=\{stats\.groupName\} \/>/)
  assert.match(formSection, /aria-describedby=\{stats\.distanceKm \? 'result-net-distance-official' : undefined\}/)
  assert.match(css, /\.personal-result-official-hint/)
})

test('反馈 5：编辑卡片按区块分组，并保留保存/取消/删除行为', () => {
  const titles = [...formSection.matchAll(/className="personal-result-section-title">([^<]+)</g)].map((m) => m[1])
  assert.deepEqual(titles, ['完赛信息与参赛组别', '成绩与时间', '越野数据', '名次'])
  assert.equal((formSection.match(/<section className="personal-result-section/g) || []).length, 4)
  assert.doesNotMatch(formSection, /personal-result-section-actions|result-notes|备注/)
  assert.match(css, /\.personal-result-section \{ display: grid; gap: var\(--space-3\); padding-top: var\(--space-3\); border-top: 1px dashed var\(--border\) \}/)
  assert.match(css, /\.personal-result-section-actions \{ padding-top: 0; border-top: 0 \}/)
  assert.match(css, /\.personal-result-fields \{ display: grid; grid-template-columns: repeat\(auto-fit, minmax\(min\(100%, 210px\), 1fr\)\)/)
  assert.match(formSection, /className=\{edit \? 'field-block personal-result-track-status' : 'personal-result-track-status'\}/)
  assert.match(formSection, /尚未上传轨迹/)
  assert.match(resultsSection, /<li key=\{record\.id\} className="personal-result-card personal-result-card-editing">\s*<ResultForm \{\.\.\.formProps\} \/>\s*<\/li>/)
  assert.match(formSection, /<button type="submit" className="btn primary" disabled=\{saving\}>/)
  assert.match(formSection, /<button type="button" className="btn" onClick=\{onCancel\} disabled=\{saving\}>取消<\/button>/)
  // 查看卡不再有编辑/删除按钮；删除入口改为编辑表单底部「保存成绩」右侧的删除图标（仅编辑已有成绩）
  assert.doesNotMatch(resultsSection, /<button type="button" className="btn danger" onClick=\{\(\) => remove\(record\)\}>/)
  assert.doesNotMatch(resultsSection, /personal-result-item-actions/)
  assert.match(formSection, /\{editing && onDelete && \(/)
  assert.match(formSection, /aria-label="删除成绩"/)
  assert.match(formSection, /className="btn personal-result-delete-icon"/)
})


test('名次输入分组并在区块内显示校验错误', () => {
  assert.match(formSection, /isTrail \? TRAIL_RANK_GROUPS : ROAD_RANK_GROUPS/)
  assert.match(formSection, /type="number" min=\{1\} step=\{1\}/)
  assert.match(formSection, /\{rankErrorText && <p id="result-rank-error" className="field-error" role="alert">\{rankErrorText\}<\/p>\}/)
  assert.match(resultsSection, /validateRankFields\(form, isTrail\)/)
})
