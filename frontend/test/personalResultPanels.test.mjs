// 个人中心「我的成绩」与「赛事照片」面板的 8 项设计反馈回归测试。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parseResultTime, formatResultTime, RESULT_TIME_PATTERN } from '../src/data/resultTime.js'

const source = readFileSync(new URL('../src/pages/MyRaceDetail.jsx', import.meta.url), 'utf8')
const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8')
const dropdown = readFileSync(new URL('../src/components/Dropdown.jsx', import.meta.url), 'utf8')
const glass = readFileSync(new URL('../src/glass.css', import.meta.url), 'utf8')
const theme = readFileSync(new URL('../src/theme.css', import.meta.url), 'utf8')
const resultsSection = source.slice(source.indexOf('function RaceResults'), source.indexOf('function RacePhotos'))
const formSection = source.slice(source.indexOf('function ResultForm'), source.indexOf('function RaceResults'))

test('反馈 1：无成绩显示「记录成绩」，已有成绩显示「修正成绩」，不再出现「添加成绩」', () => {
  assert.doesNotMatch(resultsSection, /添加成绩/)
  assert.match(resultsSection, /<IconPlus size=\{16\} \/> 记录成绩/)
  assert.match(resultsSection, /<IconEdit size=\{16\} \/> 修正成绩/)
  assert.match(resultsSection, /results\.length > 0 \? \(\s*<button[^>]*onClick=\{\(\) => openEdit\(results\[0\]\)\}/)
  assert.match(resultsSection, /onClick=\{openCreate\}/)
  assert.doesNotMatch(resultsSection, /暂无成绩记录，可点击上方「记录成绩」录入一条。/)
})

test('反馈 2：点击编辑原地替换该卡片，保存或取消后回到查看状态，不追加卡片', () => {
  assert.match(resultsSection, /function openEdit\(record\) \{[\s\S]*?setFormOpen\(false\)\s*setEditingId\(record\.id\)/)
  assert.match(resultsSection, /\{formOpen && !editingId && <ResultForm \{\.\.\.formProps\} \/>\}/)
  assert.match(resultsSection, /results\.map\(\(record\) => \{\s*if \(editingId === record\.id\) \{\s*return \(\s*<li key=\{record\.id\} className="personal-result-card personal-result-card-editing">\s*<ResultForm \{\.\.\.formProps\} \/>\s*<\/li>/)
  assert.match(resultsSection, /<li key=\{record\.id\} className="personal-result-card">/)
  assert.match(resultsSection, /function closeForm\(refresh = true\) \{[\s\S]*?setFormOpen\(false\)\s*setEditingId\(null\)/)
  assert.match(resultsSection, /closeForm\(false\)\s*load\(\)/)
  assert.equal((resultsSection.match(/<ResultForm /g) || []).length, 2)
})

test('反馈 3：编辑时参赛组别为整行大组件下拉选择，选项来自赛事组别数据；查看卡片按分组展示组别', () => {
  assert.match(resultsSection, /const groupOptions = \[\.\.\.new Set\(\[\s*\.\.\.\(Array\.isArray\(liveRace\?\.groups\)/)
  assert.match(resultsSection, /\.\.\.groups,/)
  assert.match(formSection, /<div className="personal-result-group personal-result-group-field">/)
  assert.match(formSection, /<label htmlFor="result-group" className="personal-result-group-label">参赛组别<\/label>/)
  assert.match(formSection, /<Dropdown\s+id="result-group"/)
  assert.match(formSection, /ariaLabel="参赛组别"/)
  assert.match(formSection, /options=\{\[\{ value: '', label: '请选择组别' \}, \.\.\.groupOptions\]\}/)
  assert.match(formSection, /\) : \(\s*<input\s+id="result-group"/)
  assert.match(resultsSection, /typeof name === 'string' \? name\.trim\(\) : ''\)\)\.filter\(Boolean\)/)
  assert.match(resultsSection, /\{hasGroupName && \(\s*<div className="personal-result-group">\s*<span className="personal-result-group-label">参赛组别<\/span>\s*<span className="personal-result-group-name">\{record\.groupName\}<\/span>/)
})

test('参赛组别下拉保留键盘、外部关闭、选中标记、响应式玻璃样式和 trail 主题', () => {
  assert.match(dropdown, /event\.key === 'ArrowDown'/)
  assert.match(dropdown, /event\.key === 'ArrowUp'/)
  assert.match(dropdown, /event\.key === 'Enter' \|\| event\.key === ' '/)
  assert.match(dropdown, /event\.key === 'Escape'/)
  assert.match(dropdown, /document\.addEventListener\('mousedown', handleOutside\)/)
  assert.match(dropdown, /aria-selected=\{item\.value === value\}/)
  assert.match(dropdown, /item\.value === value && <IconCheck/)
  assert.match(css, /@media \(max-width: 680px\) \{\s*\.dropdown-menu, \.account-menu-panel \{\s*position: fixed;[\s\S]*?bottom: 12px/)
  assert.match(glass, /\.dropdown-menu\{[\s\S]*?backdrop-filter:blur\(24px\)/)
  assert.match(theme, /\[data-theme="trail"\] \.dropdown-menu, \[data-theme="trail"\] \.dropdown-trigger/)
})

test('反馈 4：枪声/净成绩使用时间选择器，兼容超过 24 小时的 H:MM:SS 格式', () => {
  assert.match(formSection, /<ResultTimePicker\s+id="result-gun-time"/)
  assert.match(formSection, /<ResultTimePicker\s+id="result-net-time"/)
  const picker = readFileSync(new URL('../src/components/ResultTimePicker.jsx', import.meta.url), 'utf8')
  assert.match(picker, /inputMode="numeric"/)
  assert.match(picker, /parseResultTimeInput/)
  assert.match(picker, /applyResultTimeInputEdit/)
  assert.match(picker, /<label htmlFor=\{id\} className="result-time-label">\{label\}<\/label>/)
  assert.equal((picker.match(/<input/g) || []).length, 1)
  assert.doesNotMatch(picker, /<select|result-time-popover|result-time-toggle|result-time-units/)
  assert.match(resultsSection, /incompleteTimes\.gunTime \|\| incompleteTimes\.netTime/)
  assert.doesNotMatch(css, /result-time-popover|result-time-toggle/)
  assert.equal(RESULT_TIME_PATTERN, '\\d{1,2}:[0-5]\\d:[0-5]\\d')
  assert.deepEqual(parseResultTime('30:25:08'), { hours: 30, minutes: 25, seconds: 8 })
  assert.deepEqual(parseResultTime('4:30:00'), { hours: 4, minutes: 30, seconds: 0 })
  assert.deepEqual(parseResultTime(''), { hours: 0, minutes: 0, seconds: 0 })
  assert.equal(formatResultTime(30, 25, 8), '30:25:08')
  assert.equal(formatResultTime(4, 30, 0), '04:30:00')
})

test('反馈 5：带图标/单位的 label 图标与文字保持同一行且不换行', () => {
  const iconLabels = formSection.match(/<label htmlFor="result-[^"]+"><span className="personal-result-label-icon">[\s\S]*?<\/span><\/label>/g) || []
  assert.equal(iconLabels.length, 3)
  assert.match(formSection, /<IconRoute size=\{13\} \/> 净距离 km/)
  assert.match(formSection, /<IconMountain size=\{13\} \/> 净爬升 m/)
  assert.match(formSection, /<IconMountain size=\{13\} \/> 净下降 m/)
  assert.doesNotMatch(formSection, /<label htmlFor="result-[^"]+">\s*<Icon/)
  assert.match(css, /\.personal-result-label-icon \{ display: inline-flex; align-items: center; gap: 4px; white-space: nowrap \}/)
  assert.match(css, /\.personal-result-label-icon svg \{ flex-shrink: 0 \}/)
})

test('反馈 6：完赛状态与赛事名称/日期选择控件移除，成绩与名次字段始终可填', () => {
  const basicSection = formSection.match(/<section className="personal-result-section" aria-labelledby="result-section-basic">([\s\S]*?)<\/section>/)?.[1] || ''
  assert.doesNotMatch(basicSection, /result-status|完赛状态|result-race-name|赛事名称|result-event-date|比赛日期/)
  assert.doesNotMatch(formSection, /RESULT_STATUSES|finished &&/)
  assert.match(formSection, /<section className="personal-result-section" aria-labelledby="result-section-time">[\s\S]*?<ResultTimePicker\s+id="result-gun-time"/)
  assert.match(formSection, /<ResultTimePicker\s+id="result-net-time"/)
  assert.match(formSection, /<section className="personal-result-section" aria-labelledby="result-section-rank"[\s\S]*?group.fields.map/)
  assert.doesNotMatch(source, /FINISHED_ONLY_FIELDS/)
  assert.match(resultsSection, /function setField\(field, value\) \{[\s\S]*?setForm\(\(prev\) => \(\{ \.\.\.prev, \[field\]: value \}\)\)/)
  assert.match(resultsSection, /const submittedForm = \{\s*\.\.\.form,\s*raceId: item\.raceId,\s*raceName: liveRace\?\.name \|\| item\.name \|\| form\.raceName \|\| '',\s*eventDate: liveRace\?\.date \|\| item\.date \|\| form\.eventDate \|\| '',\s*status: 'finished',\s*\}/)
  assert.match(resultsSection, /await updateResult\(activeId\.current, submittedForm, isTrail, raceTypeFallback, payload\)/)
  assert.match(resultsSection, /await createResult\(submittedForm, isTrail, raceTypeFallback\)/)
})

test('反馈 7、8：移除成绩和照片面板的隐私说明文字', () => {
  assert.doesNotMatch(source, /成绩仅自己可见/)
  assert.doesNotMatch(source, /不做姓名或身份证号匹配/)
  assert.doesNotMatch(source, /照片仅自己可见/)
  assert.doesNotMatch(source, /单张不超过 8 MB，每场赛事最多/)
  assert.match(resultsSection, /<h2[^>]*>我的成绩<\/h2>/)
  assert.match(source, /<h2><IconImage size=\{16\} \/> 赛事照片<\/h2>/)
})
