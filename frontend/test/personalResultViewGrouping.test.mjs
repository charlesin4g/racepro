// 个人成绩查看卡片按编辑表单分组展示的设计反馈回归测试。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { transformSync } from 'esbuild'
import { hasResultValue } from '../src/data/resultPresentation.js'

const source = readFileSync(new URL('../src/pages/MyRaceDetail.jsx', import.meta.url), 'utf8')
const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8')
const resultsSection = source.slice(source.indexOf('function RaceResults'), source.indexOf('function RacePhotos'))
const formSection = source.slice(source.indexOf('function ResultForm'), source.indexOf('function RaceResults'))
const trackCardSection = source.slice(source.indexOf('function TrackCard'), source.indexOf('function RaceResults'))
const viewCard = resultsSection.slice(resultsSection.indexOf('<li key={record.id} className="personal-result-card">'))
const viewSections = [...viewCard.matchAll(/<section className="personal-result-section[^"]*" aria-label="([^"]+)">\s*<h4 className="personal-result-section-title">([^<]+)<\/h4>/g)]
  .map((match) => ({ ariaLabel: match[1], title: match[2] }))
const formTitles = [...formSection.matchAll(/className="personal-result-section-title">([^<]+)</g)].map((match) => match[1])

test('查看卡片与编辑表单使用一致的分组标题和顺序', () => {
  assert.deepEqual(formTitles, ['完赛信息与参赛组别', '成绩与时间', '越野数据', '名次'])
  assert.deepEqual(viewSections.map((section) => section.title), ['完赛信息与参赛组别', '成绩与时间', '越野数据', '名次'])
  assert.deepEqual(viewSections.map((section) => section.ariaLabel), ['完赛信息与参赛组别', '成绩与时间', '越野数据', '名次'])
  // 查看卡片不再有底部「编辑/删除」操作区
  assert.doesNotMatch(viewCard, /personal-result-section-actions|personal-result-item-actions|aria-label="操作"/)
  assert.equal((viewCard.match(/<section className="personal-result-section/g) || []).length, 4)
})

test('查看卡片保留赛事标题、日期、状态、组别与号码，日期与状态在同一行相邻', () => {
  assert.match(viewCard, /<div className="personal-result-card-head">[\s\S]*?<h3>\{record\.raceName \|\| '未命名赛事'\}<\/h3>/)
  // 日期标签在前、状态胶囊紧随其后，位于同一个 .personal-result-meta 行容器内
  assert.match(viewCard, /<div className="personal-result-meta">\s*\{record\.eventDate && \(\s*<span className="personal-result-date-tag"><IconCalendar size=\{14\} \/> \{record\.eventDate\}<\/span>\s*\)\}\s*<span className=\{`pill \$\{status\.tone\}`\}>\{status\.label\}<\/span>\s*<\/div>/)
  assert.equal((viewCard.match(/\{`pill \$\{status\.tone\}`\}/g) || []).length, 1)
  assert.doesNotMatch(viewCard, /<span><IconCalendar size=\{14\} \/> \{record\.eventDate\}<\/span>/)
  // 日期与状态同一行不拆开：容器不换行，整体随标题行换行
  assert.match(css, /\.personal-result-meta \{[^}]*display: flex; flex-wrap: nowrap; align-items: center;/)
  assert.match(css, /\.personal-result-meta \.personal-result-date-tag \{[^}]*border-radius: 999px;/)
  assert.match(css, /\.personal-result-meta \{ gap: var\(--space-2\); margin-top: var\(--space-2\) \}/)
  const basicSection = viewCard.match(/<section className="personal-result-section" aria-label="完赛信息与参赛组别">([\s\S]*?)<\/section>/)?.[1] || ''
  assert.match(viewCard, /\{\(hasGroupName \|\| hasBibNo\) && \(\s*<section className="personal-result-section" aria-label="完赛信息与参赛组别">/)
  assert.match(basicSection, /\{hasGroupName && \(\s*<div className="personal-result-group">\s*<span className="personal-result-group-label">参赛组别<\/span>\s*<span className="personal-result-group-name">\{record\.groupName\}<\/span>/)
  assert.match(basicSection, /\{hasBibNo && \(\s*<div className="personal-result-metric">\s*<span className="personal-result-metric-label">参赛号码<\/span>\s*<strong className="personal-result-metric-value">\{record\.bibNo\}<\/strong>/)
  assert.doesNotMatch(viewCard, /未填写/)
  assert.doesNotMatch(viewCard, /号码 \{record\.bibNo\}/)
})

test('参赛组别与号码均为空时隐藏整个完赛信息分组，单项有值时仍展示该项', () => {
  const basicSection = viewCard.match(/<section className="personal-result-section" aria-label="完赛信息与参赛组别">([\s\S]*?)<\/section>/)?.[1] || ''
  assert.match(resultsSection, /const hasGroupName = hasResultValue\(record\.groupName\)/)
  assert.match(resultsSection, /const hasBibNo = hasResultValue\(record\.bibNo\)/)
  assert.doesNotMatch(basicSection, /'未填写'/)
})

test('成绩与时间独立分组，仅在有值时展示，不出现「—」占位', () => {
  const timeSection = viewCard.match(/<section className="personal-result-section" aria-label="成绩与时间">([\s\S]*?)<\/section>/)?.[1] || ''
  assert.match(viewCard, /\{\(hasGunTime \|\| hasNetTime\) && \(\s*<section className="personal-result-section" aria-label="成绩与时间">/)
  assert.match(timeSection, /<IconClock size=\{14\} \/> 枪声成绩/)
  assert.match(timeSection, /\{record\.gunTime\}/)
  assert.match(timeSection, /<IconClock size=\{14\} \/> 净成绩/)
  assert.match(timeSection, /\{record\.netTime \|\| record\.finishTime\}/)
  assert.doesNotMatch(viewCard, /\|\| '—'/)
  assert.match(resultsSection, /const hasGunTime = hasResultValue\(record\.gunTime\)/)
  assert.match(resultsSection, /const hasNetTime = hasResultValue\(record\.netTime \|\| record\.finishTime\)/)
})

test('越野数据分组保留净距离/净爬升/净下降/ITRA，并以合并轨迹卡片承载 GPX 状态、地图与分段', () => {
  const trailSection = viewCard.match(/<section className="personal-result-section" aria-label="越野数据">([\s\S]*?)<\/section>/)?.[1] || ''
  assert.match(resultsSection, /const isTrailRecord = isTrail \|\| record\.raceType === 'trail'/)
  assert.match(viewCard, /\{isTrailRecord && \(\s*<section className="personal-result-section" aria-label="越野数据">/)
  assert.match(trailSection, /<IconRoute size=\{14\} \/> 净距离/)
  assert.match(trailSection, /\{Number\(record\.netDistanceKm\)\} km/)
  assert.match(trailSection, /<IconMountain size=\{14\} \/> 净爬升/)
  assert.match(trailSection, /\{Number\(record\.elevationGainM\)\} m/)
  assert.match(trailSection, /<IconMountain size=\{14\} \/> 净下降/)
  assert.match(trailSection, /\{Number\(record\.elevationLossM\)\} m/)
  assert.match(viewCard, /ITRA 表现分/)
  assert.match(trailSection, /\{Number\(record\.itraScore\)\}/)
  // 查看态官方对比：仅当成绩记录组别与赛事组别匹配时展示，距离/爬升/下降各自独立
  assert.match(resultsSection, /const viewOfficial = officialStatsForGroup\(liveRace, record\.groupName, \{ requireGroup: true \}\)/)
  assert.match(trailSection, /<strong className="personal-result-metric-value">\{Number\(record\.netDistanceKm\)\} km<\/strong>\s*<OfficialHint id=\{`view-official-distance-\$\{record\.id\}`\} value=\{viewOfficial\.distanceKm\} unit="km" groupName=\{viewOfficial\.groupName\} \/>/)
  assert.match(trailSection, /<strong className="personal-result-metric-value">\{Number\(record\.elevationGainM\)\} m<\/strong>\s*<OfficialHint id=\{`view-official-gain-\$\{record\.id\}`\} value=\{viewOfficial\.elevationGainM\} unit="m" groupName=\{viewOfficial\.groupName\} \/>/)
  assert.match(trailSection, /<strong className="personal-result-metric-value">\{Number\(record\.elevationLossM\)\} m<\/strong>\s*<OfficialHint id=\{`view-official-loss-\$\{record\.id\}`\} value=\{viewOfficial\.elevationLossM\} unit="m" groupName=\{viewOfficial\.groupName\} \/>/)
  // ITRA 表现分不展示官方对比
  assert.match(trailSection, /<span className="personal-result-metric-label">ITRA 表现分<\/span>\s*<strong className="personal-result-metric-value">\{Number\(record\.itraScore\)\}<\/strong>\s*<\/div>/)
  // 官方对比胶囊直接位于指标单元格内，不额外包裹成新分组破坏 4 列/2 列网格
  assert.doesNotMatch(trailSection, /personal-result-official-row|view-official-[^`]*-wrap/)
  assert.match(trailSection, /\{trackUrl && \(\s*<TrackCard\s+mode="view"\s+trackUrl=\{trackMapUrl\(record\)\}/)
  assert.match(trailSection, /downloadUrl=\{trackUrl\}/)
  assert.match(trailSection, /downloadName=\{record\.trackName \|\| 'track\.gpx'\}/)
  assert.match(trailSection, /splits=\{splitsByResult\[record\.id\]\}/)
  // 查看态不提供删除或上传入口
  assert.doesNotMatch(trailSection, /aria-label="删除轨迹文件"|onDeleteTrack|onTrackFile|type="file"/)
  assert.doesNotMatch(trailSection, /<TrackMap|<TrackSplits/)
  // 合并轨迹卡片只保留一个标题与边框容器；标题行默认收起，不显示 provider/文件名标签
  assert.equal((trackCardSection.match(/GPX 轨迹<\/span>/g) || []).length, 1)
  assert.doesNotMatch(trackCardSection, /GPX 轨迹地图/)
  assert.match(trackCardSection, /<span className="track-card-title"><IconRoute size=\{15\} aria-hidden="true" \/> GPX 轨迹<\/span>/)
  assert.doesNotMatch(trackCardSection, /className="track-map-provider/)
  assert.doesNotMatch(trackCardSection, /className="track-card-file"/)
  // 卡片默认收起，展开/收起按钮带 aria-expanded 与 aria-controls
  assert.match(trackCardSection, /const \[open, setOpen\] = useState\(false\)/)
  assert.match(trackCardSection, /className="track-card-toggle"[\s\S]*?aria-expanded=\{open\}[\s\S]*?aria-controls=\{contentId\}/)
  assert.match(trackCardSection, /<div id=\{contentId\} className="track-card-collapsible" hidden=\{!open\}>/)
  assert.match(trackCardSection, /\{open && \(/)
  // 收起时标题行以下全部隐藏：上传状态提示位于折叠容器内部（展开后才渲染）
  const collapsibleAt = trackCardSection.indexOf('<div id={contentId} className="track-card-collapsible"')
  const messageAt = trackCardSection.indexOf('{trackMessage && <p role="status" className="personal-result-track-message">{trackMessage}</p>}')
  assert.ok(collapsibleAt >= 0 && messageAt > collapsibleAt)
  assert.match(trackCardSection, /<div\s+className="track-card-map-pane"\s+data-upload-click=\{edit \? 'true' : undefined\}\s+onClick=\{edit \? handleMapPaneClick : undefined\}/)
  // 下载与展开图标位于地图右上角悬浮层，点击不触发卡片/地图事件
  assert.match(trackCardSection, /<div className="track-card-map-overlay" hidden=\{mapExpanded\}>/)
  assert.match(trackCardSection, /<a\s+className="track-card-map-icon track-card-download"\s+href=\{downloadUrl\}\s+download=\{downloadName \|\| 'track\.gpx'\}\s+aria-label="下载轨迹"\s+title="下载轨迹"\s+onClick=\{\(event\) => event\.stopPropagation\(\)\}/)
  assert.match(trackCardSection, /\{edit && hasTrack && onDeleteTrack && \(/)
  assert.match(trackCardSection, /\{!edit && downloadUrl && \(/)
  assert.match(trackCardSection, /aria-label="展开地图"/)
  assert.match(trackCardSection, /onClick=\{\(event\) => \{ event\.stopPropagation\(\); setMapExpanded\(true\) \}\}/)
  assert.match(trackCardSection, /<TrackMap\s+trackUrl=\{trackUrl\}\s+trackName=\{trackName\}/)
  assert.match(trackCardSection, /<TrackSplits state=\{splits\} onRetry=\{onSplitsRetry\} \/>/)
  assert.equal((source.match(/ITRA 表现分/g) || []).length, 3)
})

test('GPX 未上传时查看卡片隐藏轨迹卡片，不提供上传入口', () => {
  const trailSection = viewCard.match(/<section className="personal-result-section" aria-label="越野数据">([\s\S]*?)<\/section>/)?.[1] || ''
  assert.match(trailSection, /\{trackUrl && \(\s*<TrackCard/)
  assert.doesNotMatch(trailSection, /未上传/)
  assert.doesNotMatch(trailSection, /type="file"/)
  assert.doesNotMatch(trailSection, /\{trackUrl \? \(/)
})

test('名次独立分组，备注不展示，查看卡片不再提供编辑/删除按钮', () => {
  assert.match(viewCard, /\{ranks\.length > 0 && \(\s*<section className="personal-result-section" aria-label="名次">/)
  const rankSection = viewCard.match(/<section className="personal-result-section" aria-label="名次">([\s\S]*?)<\/section>/)?.[1] || ''
  assert.match(rankSection, /ranks\.map/)
  assert.doesNotMatch(viewCard, /record\.notes|personal-result-notes-text|备注/)
  assert.doesNotMatch(viewCard, /openEdit\(record\)|remove\(record\)|data-result-edit-id/)
  assert.doesNotMatch(viewCard, /<button/)
  // 编辑入口仍保留在顶部操作区（修正成绩）
  assert.match(resultsSection, /onClick=\{\(\) => openEdit\(results\[0\]\)\}/)
})

test('空值判定避免空字段渲染「—」占位，语义与数值 0 保持一致', () => {
  assert.equal(hasResultValue(null), false)
  assert.equal(hasResultValue(undefined), false)
  assert.equal(hasResultValue(''), false)
  assert.equal(hasResultValue('   '), false)
  assert.equal(hasResultValue(0), true)
  assert.equal(hasResultValue('0'), true)
  assert.equal(hasResultValue('B0325'), true)
  assert.match(resultsSection, /const ranks = rankMetrics\(record, isTrailRecord\)/)
  assert.match(resultsSection, /const hasTrailData = hasResultValue\(record\.netDistanceKm\)/)
})

test('查看卡片复用分组分隔样式并适配窄屏', () => {
  assert.match(css, /\.personal-result-card > \.personal-result-card-head \+ \.personal-result-section \{ padding-top: 0; border-top: none \}/)
  assert.match(css, /\.personal-result-card \.personal-result-group \{ grid-column: 1 \/ -1; min-height: 52px \}/)
  assert.match(css, /\.personal-result-card \.personal-result-metrics,\s*\.personal-result-card \.personal-result-trail-metrics,\s*\.personal-result-card \.personal-result-trail-metrics-five \{ grid-template-columns: repeat\(auto-fit, minmax\(min\(100%, 210px\), 1fr\)\) \}/)
  assert.match(css, /@media \(max-width: 680px\) \{[\s\S]*?\.personal-result-metrics, \.personal-result-trail-metrics, \.personal-result-trail-metrics-five,\s*\.personal-result-card \.personal-result-metrics, \.personal-result-card \.personal-result-trail-metrics,\s*\.personal-result-card \.personal-result-trail-metrics-five \{ grid-template-columns: repeat\(2, minmax\(0, 1fr\)\) \}/)
})

test('MyRaceDetail.jsx 通过 JSX 语法校验', () => {
  assert.doesNotThrow(() => transformSync(source, { loader: 'jsx', jsx: 'automatic' }))
})
