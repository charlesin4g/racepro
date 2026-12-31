// .ics 导出纯函数：RFC 5545（CRLF/转义/折行/UID 稳定）、全天/定时/多日、VALARM、缺失与非法字段跳过。
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  DISCLAIMER,
  buildCalendar,
  buildIcsEvent,
  buildRaceCalendarEvents,
  calendarFileName,
  escapeIcsText,
  eventUid,
  foldIcsLine,
  serializeCalendar,
} from '../src/data/icsExport.js'

const STAMP = new Date('2026-12-31T00:00:00Z')

test('文本转义：反斜杠、分号、逗号与换行', () => {
  assert.equal(escapeIcsText('a\\b;c,d\ne'), 'a\\\\b\\;c\\,d\\ne')
  assert.equal(escapeIcsText('第一行\r\n第二行'), '第一行\\n第二行')
  assert.equal(escapeIcsText(null), '')
  assert.equal(escapeIcsText('黄山, 挑战赛;A'), '黄山\\, 挑战赛\\;A')
})

test('折行：每行不超过 75 octets，续行以空格开头，不切断中文', () => {
  const short = 'SUMMARY:短标题'
  assert.equal(foldIcsLine(short), short)
  const long = `DESCRIPTION:${'中文测试内容'.repeat(30)}`
  const folded = foldIcsLine(long)
  const lines = folded.split('\r\n')
  assert.ok(lines.length > 1)
  const encoder = new TextEncoder()
  for (const line of lines) assert.ok(encoder.encode(line).length <= 75, `line too long: ${encoder.encode(line).length}`)
  for (const line of lines.slice(1)) assert.ok(line.startsWith(' '))
  assert.equal(folded.replace(/\r\n /g, ''), long)
  // 折行后不残留替换字符（没把多字节字切断）
  assert.ok(!folded.includes('\uFFFD'))
})

test('UID 稳定：同一输入多次生成一致，组别/类型不同则不同', () => {
  const a = eventUid('race-1', '42K组', 'race')
  const b = eventUid('race-1', '42K组', 'race')
  assert.equal(a, b)
  assert.notEqual(a, eventUid('race-1', '20K组', 'race'))
  assert.notEqual(a, eventUid('race-1', '42K组', 'deadline'))
  assert.notEqual(a, eventUid('race-2', '42K组', 'race'))
  assert.ok(a.endsWith('@racepro.local'))
  assert.ok(!/\s/.test(a))
})

test('定时事件（TZID=Asia/Shanghai）与 VALARM 多个提前量', () => {
  const lines = buildIcsEvent({
    uid: 'u-1',
    summary: '黄山挑战赛 · 42K组',
    description: '备注',
    location: '黄山',
    startDate: '2027-03-21',
    startTime: '06:30',
    endDate: '2027-03-21',
    endTime: '17:30',
    allDay: false,
    alarms: [{ days: 1, description: '赛前 1 天' }, { days: 7, description: '赛前 7 天' }],
    stamp: STAMP,
  })
  const joined = lines.join('\n')
  assert.match(joined, /^BEGIN:VEVENT$/m)
  assert.match(joined, /^DTSTART;TZID=Asia\/Shanghai:20270321T063000$/m)
  assert.match(joined, /^DTEND;TZID=Asia\/Shanghai:20270321T173000$/m)
  assert.match(joined, /^UID:u-1$/m)
  assert.match(joined, /^DTSTAMP:20261231T000000Z$/m)
  assert.equal((joined.match(/BEGIN:VALARM/g) || []).length, 2)
  assert.match(joined, /^TRIGGER;RELATED=START:-P1D$/m)
  assert.match(joined, /^TRIGGER;RELATED=START:-P7D$/m)
  assert.match(joined, /^ACTION:DISPLAY$/m)
})

test('全天事件（VALUE=DATE）与多日事件：DTEND 为结束日的次日', () => {
  const single = buildIcsEvent({ uid: 'u-2', summary: '赛事', startDate: '2027-03-21', allDay: true, stamp: STAMP }).join('\n')
  assert.match(single, /^DTSTART;VALUE=DATE:20270321$/m)
  assert.match(single, /^DTEND;VALUE=DATE:20270322$/m)
  const multi = buildIcsEvent({ uid: 'u-3', summary: '赛事', startDate: '2027-03-21', endDate: '2027-03-22', allDay: true, stamp: STAMP }).join('\n')
  assert.match(multi, /^DTSTART;VALUE=DATE:20270321$/m)
  assert.match(multi, /^DTEND;VALUE=DATE:20270323$/m)
  // 缺少日期/UID/标题 → 不生成
  assert.equal(buildIcsEvent({ uid: 'u', summary: 'x', startDate: 'bad' }), null)
  assert.equal(buildIcsEvent({ uid: '', summary: 'x', startDate: '2027-03-21' }), null)
})

test('VCALENDAR 外壳：CRLF、PRODID、上海时区 VTIMEZONE 与 75 octet 折行', () => {
  const content = serializeCalendar([['BEGIN:VEVENT', 'UID:x', 'END:VEVENT']], { name: 'RacePro 我的赛事', stamp: STAMP })
  assert.ok(content.includes('\r\n'))
  assert.ok(!/[^\r]\n/.test(content), '所有换行必须是 CRLF')
  assert.match(content, /^BEGIN:VCALENDAR\r\nVERSION:2\.0\r\nPRODID:/)
  assert.match(content, /BEGIN:VTIMEZONE\r\nTZID:Asia\/Shanghai\r\nBEGIN:STANDARD\r\nDTSTART:19700101T000000\r\nTZOFFSETFROM:\+0800\r\nTZOFFSETTO:\+0800/)
  assert.ok(content.endsWith('END:VCALENDAR\r\n'))
  const encoder = new TextEncoder()
  for (const line of content.split('\r\n')) assert.ok(encoder.encode(line).length <= 75, `line too long: ${line}`)
})

test('开赛事件：HH:MM 用赛事日期补齐、预计关门结束、多日、组别名匹配与回退、非官方备注', () => {
  const race = {
    id: 'huangshan',
    name: '黄山国际登山挑战赛',
    date: '2027-03-21',
    dateEnd: '2027-03-22',
    deadline: '2027-03-01T18:00',
    location: '黄山',
    groups: [
      { name: '42K组', startTime: '06:30', cutoff: '11 小时' },
      { name: '20K组', startTime: '08:30', cutoff: '候选制' },
    ],
  }
  const { events, warnings } = buildRaceCalendarEvents(race, { selectedGroups: ['42K组', '不存在的组别'], leadDays: [1, 3], stamp: STAMP })
  assert.deepEqual(warnings, [])
  assert.equal(events.filter((event) => event.kind === 'race').length, 1, '不存在的组别不生成事件，也不额外回退')
  assert.equal(events.filter((event) => event.kind === 'deadline').length, 1)
  const raceEvent = events.find((event) => event.kind === 'race')
  assert.equal(raceEvent.summary, '黄山国际登山挑战赛 · 42K组')
  const text = raceEvent.lines.join('\n')
  assert.match(text, /^DTSTART;TZID=Asia\/Shanghai:20270321T063000$/m)
  // 多日赛事：事件结束到 dateEnd 次日
  assert.match(text, /^DTEND;TZID=Asia\/Shanghai:20270323T000000$/m)
  assert.match(text, /预计关门时间：2027-03-21 17:30/)
  assert.match(text, /非官方日程，以主办方公告为准/)
  assert.equal((text.match(/BEGIN:VALARM/g) || []).length, 2)
  assert.match(text, /^TRIGGER;RELATED=START:-P1D$/m)
  assert.match(text, /^TRIGGER;RELATED=START:-P3D$/m)

  // 20K 组：cutoff 非数字 → 省略关门相关字段且不报错；未指定 dateEnd 时结束于预计关门时刻
  const single = {
    ...race,
    dateEnd: '',
    groups: [{ name: '20K组', startTime: '08:30', cutoff: '候选制' }],
  }
  const twenty = buildRaceCalendarEvents(single, { selectedGroups: ['20K组'], leadDays: [1], stamp: STAMP }).events.find((event) => event.kind === 'race')
  const twentyText = twenty.lines.join('\n')
  assert.match(twentyText, /^DTSTART;TZID=Asia\/Shanghai:20270321T083000$/m)
  assert.doesNotMatch(twentyText, /关门时长：|预计关门时间：/)
  assert.doesNotMatch(twentyText, /^DTEND;TZID=/m)

  // 回退赛事级（未选择组别）：全天事件，带赛前 VALARM
  const fallbackRace = { ...single, name: '无组别赛事', groups: [] }
  const fallback = buildRaceCalendarEvents(fallbackRace, { selectedGroups: [], leadDays: [7], stamp: STAMP }).events.find((event) => event.kind === 'race')
  assert.equal(fallback.allDay, true)
  const fallbackText = fallback.lines.join('\n')
  assert.match(fallbackText, /^DTSTART;VALUE=DATE:20270321$/m)
  assert.match(fallbackText, /^DTEND;VALUE=DATE:20270322$/m)
  assert.equal((fallbackText.match(/BEGIN:VALARM/g) || []).length, 1)

  // 无 dateEnd，但 startTime + cutoff 可解析且为单日：事件结束于预计关门时刻
  const timed = {
    id: 'timed', name: '单日赛事', date: '2027-03-21', deadline: '',
    groups: [{ name: '全马', startTime: '07:00', cutoff: '9.5 小时' }],
  }
  const timedEvent = buildRaceCalendarEvents(timed, { selectedGroups: ['全马'], leadDays: [], stamp: STAMP }).events.find((event) => event.kind === 'race')
  const timedText = timedEvent.lines.join('\n')
  assert.match(timedText, /^DTSTART;TZID=Asia\/Shanghai:20270321T070000$/m)
  assert.match(timedText, /^DTEND;TZID=Asia\/Shanghai:20270321T163000$/m)
  assert.equal((timedText.match(/BEGIN:VALARM/g) || []).length, 0, '未选提醒提前量时无 VALARM')
})

test('报名截止事件：可解析时分→定时，仅日期→全天，缺失→跳过', () => {
  const timed = buildRaceCalendarEvents({ id: 'a', name: 'A', date: '2027-03-21', deadline: '2027-03-01T18:00', groups: [] }, { stamp: STAMP })
  const deadline = timed.events.find((event) => event.kind === 'deadline')
  assert.match(deadline.lines.join('\n'), /^DTSTART;TZID=Asia\/Shanghai:20270301T180000$/m)
  assert.match(deadline.lines.join('\n'), /^DTEND;TZID=Asia\/Shanghai:20270301T183000$/m)
  const allDay = buildRaceCalendarEvents({ id: 'b', name: 'B', date: '2027-03-21', deadline: '2027-03-01', groups: [] }, { stamp: STAMP })
  assert.match(allDay.events.find((event) => event.kind === 'deadline').lines.join('\n'), /^DTSTART;VALUE=DATE:20270301$/m)
  const none = buildRaceCalendarEvents({ id: 'c', name: 'C', date: '2027-03-21', deadline: '待定', groups: [] }, { stamp: STAMP })
  assert.equal(none.events.filter((event) => event.kind === 'deadline').length, 0)
})

test('报名截止跨零点：DTSTART 23:45 时 DTEND 落到次日 00:15，不早于开始', () => {
  const built = buildRaceCalendarEvents({ id: 'night', name: '夜猫子截止', date: '2027-05-01', deadline: '2027-03-01T23:45', groups: [] }, { stamp: STAMP })
  const text = built.events.find((event) => event.kind === 'deadline').lines.join('\n')
  assert.match(text, /^DTSTART;TZID=Asia\/Shanghai:20270301T234500$/m)
  assert.match(text, /^DTEND;TZID=Asia\/Shanghai:20270302T001500$/m)
})

test('起跑时间带完整日期且与赛事日期不同：DTSTART 使用起跑日期，备注与关门推算一致', () => {
  const race = {
    id: 'shift', name: '跨日起跑赛', date: '2027-03-21', dateEnd: '', deadline: '',
    groups: [{ name: '全程', startTime: '2027-03-22T07:00', cutoff: '6 小时' }],
  }
  const event = buildRaceCalendarEvents(race, { selectedGroups: ['全程'], leadDays: [], stamp: STAMP }).events.find((item) => item.kind === 'race')
  const text = event.lines.join('\n')
  assert.match(text, /^DTSTART;TZID=Asia\/Shanghai:20270322T070000$/m)
  assert.match(text, /^DTEND;TZID=Asia\/Shanghai:20270322T130000$/m)
  assert.match(text, /起跑时间：2027-03-22 07:00/)
  assert.match(text, /预计关门时间：2027-03-22 13:00/)
  // 事件跨度 6 小时，而不是 30 小时
  assert.equal(event.startDate, '2027-03-22')
})

test('缺失日期与非法日期：跳过开赛事件并给出提示，不抛出', () => {
  const missing = buildCalendar({ items: [{ race: { id: 'x', name: 'X', date: '', deadline: '2027-01-01' } }], stamp: STAMP })
  assert.equal(missing.events.length, 1)
  assert.equal(missing.events[0].kind, 'deadline')
  assert.ok(missing.warnings.some((warning) => warning.code === 'missing-date' && warning.raceId === 'x'))
  const bad = buildCalendar({ items: [{ race: { id: 'y', name: 'Y', date: '2027-02-30', deadline: '' } }], stamp: STAMP })
  assert.equal(bad.eventCount, 0)
  assert.equal(bad.content, '')
  assert.ok(bad.warnings.some((warning) => warning.code === 'missing-date'))
  // 缺 raceId / 空列表不报错
  assert.equal(buildCalendar({ items: [{ race: { name: '无 ID' } }], stamp: STAMP }).eventCount, 0)
  assert.equal(buildCalendar({ items: [], stamp: STAMP }).content, '')
  assert.equal(buildCalendar().content, '')
})

test('快照回退事件：无组别/详情失败时生成全天事件并提示', () => {
  const built = buildCalendar({
    items: [{ race: { id: 's', name: '快照赛事', date: '2027-04-01', deadline: '', groups: [] }, snapshot: true }],
    leadDays: [1],
    stamp: STAMP,
  })
  assert.equal(built.eventCount, 1)
  assert.equal(built.events[0].allDay, true)
  assert.ok(built.warnings.some((warning) => warning.code === 'snapshot'))
  assert.match(built.events[0].lines.join('\n'), /^DTSTART;VALUE=DATE:20270401$/m)
})

test('批量导出：多场赛事 UID 去重、文件名稳定、默认提前量 1/3 天', () => {
  const race = (id, name) => ({ id, name, date: '2027-05-01', deadline: '2027-04-01T12:00', groups: [] })
  const built = buildCalendar({
    items: [{ race: race('a', 'A') }, { race: race('a', 'A') }, { race: race('b', 'B') }],
    now: STAMP,
  })
  assert.deepEqual(built.leadDays, [1, 3])
  assert.equal(built.events.filter((event) => event.uid.includes('-a-')).length, 2, '同一场重复条目只出一份开赛+截止')
  assert.equal(built.events.length, 4)
  assert.equal(new Set(built.events.map((event) => event.uid)).size, 4)
  assert.equal(built.filename, 'racepro-calendar-20261231.ics')
  assert.ok(built.content.includes('非官方日程，以主办方公告为准') || built.content.includes('以主办方公告为准'))
  assert.match(calendarFileName(STAMP), /^racepro-calendar-\d{8}\.ics$/)
  assert.equal(calendarFileName(new Date('invalid')), 'racepro-calendar.ics')
  // 空提前量 → 仍生成事件，但无 VALARM
  const noAlarm = buildCalendar({ items: [{ race: race('c', 'C') }], leadDays: [], now: STAMP })
  assert.ok(noAlarm.eventCount > 0)
  assert.ok(!noAlarm.content.includes('BEGIN:VALARM'))
  // 非法/越界提前量被过滤
  assert.deepEqual(buildCalendar({ items: [{ race: race('d', 'D') }], leadDays: [0, -1, 99, 2, '3'], now: STAMP }).leadDays, [2, 3])
})

test('转义与折行贯穿完整日历，常量文案正确', () => {
  assert.equal(DISCLAIMER, '非官方日程，以主办方公告为准')
  const built = buildCalendar({
    items: [{ race: { id: 'e', name: '赛事;名称,带逗号\\反斜杠', date: '2027-05-01', deadline: '', groups: [{ name: '10K;组', startTime: '08:00', cutoff: '3 小时' }] }, selectedGroups: ['10K;组'] }],
    leadDays: [1],
    stamp: STAMP,
  })
  // 长行会被折行，先展开续行再断言内容
  const unfolded = built.content.replace(/\r\n /g, '')
  assert.match(unfolded, /SUMMARY:赛事\\;名称\\,带逗号\\\\反斜杠 · 10K\\;组/)
  assert.ok(!/[^\r]\n/.test(built.content))
})
