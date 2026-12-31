import { useEffect, useRef } from 'react'
import MobileResultTimePicker from './MobileResultTimePicker'
import MobileRaceGpxCard from './MobileRaceGpxCard'
import {
  ITRA_INVALID_MESSAGE,
  ROAD_RANK_GROUPS,
  RESULT_INCOMPLETE_TIME_PREFIX,
  STANDARD_GROUPS,
  TRAIL_RANK_GROUPS,
  gearSelectOptions,
  gearSelectValue,
  officialStatsForGroup,
  standardGroupLabel,
  validateSourceUrl,
} from '../raceDetail'

function OfficialHint({ id, value, unit, groupName }) {
  if (!value) return null
  const prefix = groupName ? `官方（${groupName}）` : '官方'
  return <p id={id} className="mobile-result-official-hint">{prefix}：{value} {unit}</p>
}

// 成绩新建/编辑表单：字段、校验文案与 PC ResultForm 一致，移动端改用单列布局与 native 控件。
export default function MobileResultForm({
  form,
  groupOptions,
  isTrail,
  officialStats,
  saving,
  formError,
  rankError,
  onRankInvalid,
  trackUrl,
  onTimeIncompleteChange,
  onFieldChange,
  onSubmit,
  onCancel,
  onDelete = null,
  onTrackFile,
  onDeleteTrack = null,
  actionError = '',
  trackMessage,
  splits = null,
  onSplitsRetry = null,
  autoExpand = false,
  editing = false,
  timeErrorField = '',
  errorFocusKey = 0,
  sourceNotice = '',
  gearItems = [],
  gearLoading = false,
  gearError = '',
  gearName = '',
}) {
  const stats = officialStats || {}
  const headRef = useRef(null)
  const summaryRef = useRef(null)

  useEffect(() => {
    const node = headRef.current
    if (node && typeof node.focus === 'function') node.focus()
  }, [])

  const sourceUrlError = validateSourceUrl(form.sourceUrl)
  const gearValue = gearSelectValue(form)
  const gearOptions = gearSelectOptions(gearItems, {
    currentGearId: gearValue,
    currentGearName: gearName,
    loading: gearLoading,
    listLoaded: !gearError,
  })
  const showGearError = Boolean(gearError) && !gearLoading

  useEffect(() => {
    if (!errorFocusKey) return
    let node = summaryRef.current
    if (sourceUrlError && typeof document !== 'undefined') {
      node = document.getElementById('mobile-result-source-url') || node
    }
    if (node && typeof node.focus === 'function') node.focus()
  }, [errorFocusKey])

  const hasFieldTimeError = formError.startsWith(RESULT_INCOMPLETE_TIME_PREFIX)
  const gunTimeError = hasFieldTimeError && (timeErrorField === 'gunTime' || (!timeErrorField && !formError.includes('净成绩')))
    ? formError
    : ''
  const netTimeError = hasFieldTimeError && (timeErrorField === 'netTime' || (!timeErrorField && formError.includes('净成绩')))
    ? formError
    : ''
  const rankErrorField = rankError && typeof rankError === 'object' ? rankError.field : ''
  const rankErrorText = rankError && typeof rankError === 'object' ? rankError.message : (rankError || '')
  const rankGroups = isTrail ? TRAIL_RANK_GROUPS : ROAD_RANK_GROUPS
  const rankFieldOrder = rankGroups.flatMap((group) => group.fields.map(([field]) => field))
  const rankTargetId = (field) => {
    const index = rankFieldOrder.indexOf(field)
    return index < 0 ? 'mobile-result-rank-0' : `mobile-result-rank-${index}`
  }

  const summaryErrors = []
  if (formError) {
    if (formError.startsWith(RESULT_INCOMPLETE_TIME_PREFIX)) {
      summaryErrors.push({ key: 'time', message: formError, target: 'mobile-result-time' })
    } else if (formError.startsWith('ITRA')) {
      summaryErrors.push({ key: 'form', message: formError, target: 'mobile-result-itra-score' })
    } else {
      summaryErrors.push({ key: 'form', message: formError, target: 'mobile-result-form-error' })
    }
  }
  if (rankErrorText && !summaryErrors.some((item) => item.message === rankErrorText)) {
    summaryErrors.push({ key: 'rank', message: rankErrorText, target: rankTargetId(rankErrorField) })
  }
  if (sourceUrlError && errorFocusKey > 0 && !summaryErrors.some((item) => item.message === sourceUrlError)) {
    summaryErrors.push({ key: 'source', message: sourceUrlError, target: 'mobile-result-source-url' })
  }
  const hasErrorSummary = summaryErrors.length > 0
  const itraError = formError.startsWith('ITRA')
  const metaParts = [form.raceName, form.eventDate].filter(Boolean)
  const hasTrack = Boolean(form.trackName || trackUrl)

  function focusTarget(targetId) {
    if (typeof document === 'undefined') return
    const element = document.getElementById(targetId)
    if (!element) return
    const focusEl = element.matches?.('input, textarea, select, button, a, h3, [tabindex]')
      ? element
      : element.querySelector?.('input, textarea, select, button, a, [tabindex]') || element
    if (typeof focusEl.focus === 'function') focusEl.focus()
    if (typeof focusEl.scrollIntoView === 'function') focusEl.scrollIntoView({ block: 'center' })
  }

  return (
    <form
      ref={headRef}
      tabIndex={-1}
      role="form"
      aria-label={editing ? '编辑成绩' : '记录成绩'}
      className="mobile-result-form"
      onSubmit={onSubmit}
      noValidate
    >
      <fieldset disabled={saving} className="mobile-result-fieldset">
        {metaParts.length > 0 && (
          <p className="mobile-result-form-meta">{metaParts.join(' · ')}</p>
        )}
        {hasErrorSummary && (
          <div
            ref={summaryRef}
            tabIndex={-1}
            role="group"
            aria-labelledby="mobile-result-error-summary-title"
            className="mobile-race-error-row"
          >
            <p id="mobile-result-error-summary-title">请先修正以下问题</p>
            <ul className="mobile-import-ignored-list">
              {summaryErrors.map((item) => (
                <li key={item.key}>
                  <button
                    type="button"
                    className="mobile-detail-btn"
                    onClick={() => focusTarget(item.target)}
                  >
                    {item.message}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {sourceNotice && <p className="mobile-race-notice" role="status">{sourceNotice}</p>}

        <section className="mobile-result-form-section" aria-labelledby="mobile-result-section-basic">
          <h3 id="mobile-result-section-basic" className="mobile-result-form-title">完赛信息与参赛组别</h3>
          <div className="mobile-result-form-grid">
            <div className="mobile-field">
              <label htmlFor="mobile-result-group">参赛组别</label>
              {groupOptions.length ? (
                <select
                  id="mobile-result-group"
                  value={form.groupName}
                  onChange={(event) => onFieldChange('groupName', event.target.value)}
                >
                  <option value="">请选择组别</option>
                  {groupOptions.map((name) => (
                    <option key={name} value={name}>{name}</option>
                  ))}
                </select>
              ) : (
                <input
                  id="mobile-result-group"
                  value={form.groupName}
                  onChange={(event) => onFieldChange('groupName', event.target.value)}
                  maxLength={50}
                  placeholder="例如 100KM 组"
                />
              )}
            </div>
            <div className="mobile-field">
              <label htmlFor="mobile-result-bib">参赛号码</label>
              <input
                id="mobile-result-bib"
                value={form.bibNo}
                onChange={(event) => onFieldChange('bibNo', event.target.value)}
                maxLength={20}
              />
            </div>
            <div className="mobile-field">
              <label htmlFor="mobile-result-standard-group">标准距离组别</label>
              <select
                id="mobile-result-standard-group"
                value={form.standardGroup || ''}
                onChange={(event) => onFieldChange('standardGroup', event.target.value)}
              >
                <option value="">未选择（不参与 PB）</option>
                {STANDARD_GROUPS.map((group) => (
                  <option key={group} value={group}>{standardGroupLabel(group)}</option>
                ))}
              </select>
              <p className="mobile-field-hint">
                按赛事距离自动推荐用于个人最佳（PB）的组别，可手动改选「其他」；未选择不参与 PB。
              </p>
            </div>
            <div className="mobile-field">
              <label htmlFor="mobile-result-source-url">来源链接</label>
              <input
                id="mobile-result-source-url"
                type="url"
                inputMode="url"
                value={form.sourceUrl || ''}
                onChange={(event) => onFieldChange('sourceUrl', event.target.value)}
                placeholder="可选，原成绩页链接"
                autoComplete="off"
                spellCheck={false}
                aria-invalid={sourceUrlError ? 'true' : undefined}
                aria-describedby={sourceUrlError ? 'mobile-result-source-url-error' : 'mobile-result-source-url-hint'}
              />
              {sourceUrlError
                ? <p id="mobile-result-source-url-error" className="mobile-field-error" role="alert">{sourceUrlError}</p>
                : <p id="mobile-result-source-url-hint" className="mobile-field-hint">链接会随成绩一起保存，方便日后核对。</p>}
            </div>
            <div className="mobile-field">
              <label htmlFor="mobile-result-gear">装备（选填）</label>
              <select
                id="mobile-result-gear"
                value={gearValue}
                onChange={(event) => onFieldChange('gearId', event.target.value)}
                disabled={saving || gearLoading}
                aria-describedby={showGearError ? 'mobile-result-gear-hint' : undefined}
              >
                {gearOptions.map((option) => (
                  <option key={option.value} value={option.value} disabled={Boolean(option.disabled)}>
                    {option.label}
                  </option>
                ))}
              </select>
              {showGearError && (
                <p id="mobile-result-gear-hint" className="mobile-field-hint" role="status">
                  装备列表加载失败，不影响保存其他内容，稍后可重试。
                </p>
              )}
            </div>
          </div>
        </section>

        <section className="mobile-result-form-section" aria-labelledby="mobile-result-time">
          <h3 id="mobile-result-time" className="mobile-result-form-title">成绩与时间</h3>
          <div className="mobile-result-form-grid">
            <MobileResultTimePicker
              id="mobile-result-gun-time"
              label="枪声成绩"
              value={form.gunTime}
              invalid={Boolean(gunTimeError)}
              error={gunTimeError}
              onChange={(value) => onFieldChange('gunTime', value)}
              onIncompleteChange={(incomplete) => onTimeIncompleteChange('gunTime', incomplete)}
            />
            <MobileResultTimePicker
              id="mobile-result-net-time"
              label="净成绩"
              value={form.netTime}
              invalid={Boolean(netTimeError)}
              error={netTimeError}
              onChange={(value) => onFieldChange('netTime', value)}
              onIncompleteChange={(incomplete) => onTimeIncompleteChange('netTime', incomplete)}
            />
          </div>
        </section>

        {isTrail && (
          <section className="mobile-result-form-section" aria-labelledby="mobile-result-section-trail">
            <h3 id="mobile-result-section-trail" className="mobile-result-form-title">越野数据</h3>
            <div className="mobile-result-form-grid">
              <div className="mobile-field">
                <label htmlFor="mobile-result-net-distance">净距离 km</label>
                <input
                  id="mobile-result-net-distance"
                  type="number"
                  min={0}
                  max={1000}
                  step="0.01"
                  inputMode="decimal"
                  value={form.netDistanceKm}
                  onChange={(event) => onFieldChange('netDistanceKm', event.target.value)}
                  placeholder="例如 102.50"
                  aria-describedby={stats.distanceKm ? 'mobile-result-net-distance-official' : undefined}
                />
                <OfficialHint id="mobile-result-net-distance-official" value={stats.distanceKm} unit="km" groupName={stats.groupName} />
              </div>
              <div className="mobile-field">
                <label htmlFor="mobile-result-elevation-gain">净爬升 m</label>
                <input
                  id="mobile-result-elevation-gain"
                  type="number"
                  min={0}
                  max={50000}
                  step={1}
                  inputMode="numeric"
                  value={form.elevationGainM}
                  onChange={(event) => onFieldChange('elevationGainM', event.target.value)}
                  placeholder="例如 5200"
                  aria-describedby={stats.elevationGainM ? 'mobile-result-elevation-gain-official' : undefined}
                />
                <OfficialHint id="mobile-result-elevation-gain-official" value={stats.elevationGainM} unit="m" groupName={stats.groupName} />
              </div>
              <div className="mobile-field">
                <label htmlFor="mobile-result-elevation-loss">净下降 m</label>
                <input
                  id="mobile-result-elevation-loss"
                  type="number"
                  min={0}
                  max={50000}
                  step={1}
                  inputMode="numeric"
                  value={form.elevationLossM}
                  onChange={(event) => onFieldChange('elevationLossM', event.target.value)}
                  placeholder="例如 5180"
                  aria-describedby={stats.elevationLossM ? 'mobile-result-elevation-loss-official' : undefined}
                />
                <OfficialHint id="mobile-result-elevation-loss-official" value={stats.elevationLossM} unit="m" groupName={stats.groupName} />
              </div>
              <div className="mobile-field">
                <label htmlFor="mobile-result-itra-score">ITRA 表现分</label>
                <input
                  id="mobile-result-itra-score"
                  type="number"
                  min={0}
                  step={1}
                  inputMode="numeric"
                  aria-invalid={itraError ? 'true' : undefined}
                  aria-describedby={itraError ? 'mobile-result-form-error' : undefined}
                  value={form.itraScore}
                  onChange={(event) => onFieldChange('itraScore', event.target.value)}
                  placeholder="非负整数"
                />
              </div>
              <MobileRaceGpxCard
                mode="edit"
                trackUrl={trackUrl}
                trackName={form.trackName}
                hasTrack={hasTrack}
                saving={saving}
                onTrackFile={onTrackFile}
                onDeleteTrack={onDeleteTrack}
                trackMessage={trackMessage}
                splits={splits}
                onSplitsRetry={onSplitsRetry}
                autoExpand={autoExpand}
              />
            </div>
          </section>
        )}

        <section className="mobile-result-form-section" aria-labelledby="mobile-result-section-rank">
          <h3 id="mobile-result-section-rank" className="mobile-result-form-title">名次</h3>
          {rankGroups.map((group) => (
            <div className="mobile-result-rank-group" key={group.label}>
              {!isTrail && <h4 className="mobile-result-rank-heading">{group.label}</h4>}
              <div className="mobile-result-form-grid mobile-result-rank-fields">
                {group.fields.map(([field, label]) => {
                  const flatIndex = rankFieldOrder.indexOf(field)
                  const blockId = `mobile-result-rank-${flatIndex < 0 ? 0 : flatIndex}`
                  return (
                    <div className="mobile-field" key={field} id={blockId}>
                      <label htmlFor={`mobile-result-${field}`}>{label}</label>
                      <input
                        id={`mobile-result-${field}`}
                        type="number"
                        min={1}
                        step={1}
                        inputMode="numeric"
                        aria-invalid={rankErrorField === field ? 'true' : undefined}
                        aria-describedby={rankErrorField === field ? 'mobile-result-rank-error' : undefined}
                        value={form[field]}
                        onChange={(event) => onFieldChange(field, event.target.value)}
                        onInvalid={(event) => {
                          event.preventDefault()
                          onRankInvalid?.(field)
                        }}
                        placeholder={field.startsWith('total') ? '请输入总人数（选填）' : '请输入名次（选填）'}
                      />
                    </div>
                  )
                })}
              </div>
            </div>
          ))}
          {rankErrorText && <p id="mobile-result-rank-error" className="mobile-field-error" role="alert">{rankErrorText}</p>}
        </section>

        {formError && !hasFieldTimeError && (
          <p id="mobile-result-form-error" tabIndex={-1} className="mobile-field-error" role="alert">{formError}</p>
        )}
        {actionError && actionError !== formError && (
          <p id="mobile-result-action-error" className="mobile-field-error" role="alert">{actionError}</p>
        )}
        {itraError && formError !== ITRA_INVALID_MESSAGE && (
          <p className="mobile-field-error" role="alert">{formError}</p>
        )}

        <div className="mobile-result-form-actions">
          <button type="button" className="mobile-btn" onClick={onCancel} disabled={saving}>取消</button>
          <button type="submit" className="mobile-btn is-primary" disabled={saving}>
            {saving ? '保存中…' : '保存成绩'}
          </button>
          {editing && onDelete && (
            <button
              type="button"
              className="mobile-btn is-danger"
              onClick={onDelete}
              disabled={saving}
              aria-label="删除成绩"
            >
              删除成绩
            </button>
          )}
        </div>
      </fieldset>
    </form>
  )
}

