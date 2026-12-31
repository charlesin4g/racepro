import { useEffect, useState } from 'react'
import { fetchQualitySummary, QUALITY_METRICS, QUALITY_REVIEW_STATUS_KEYS, reviewStatusLabel } from '../data/adminQuality'
import { IconRefresh, IconShield } from '../components/Icons'

/**
 * 管理端 /admin/ 顶部运营看板（GET admin/quality-summary）。
 * - reviewStatus 四组计数：点击按 reviewStatus 筛选赛事列表。
 * - 六项质量指标：点击按 quality 筛选赛事列表。
 * - 卡片是按钮语义（键盘可达 + aria-label），并与赛事列表请求互不阻塞。
 */
export default function QualitySummary({ reviewStatus = '', quality = '', onSelect, onClear }) {
  const [state, setState] = useState({ loading: true, data: null, error: '' })
  const [retryToken, setRetryToken] = useState(0)

  useEffect(() => {
    let active = true
    const controller = new AbortController()
    setState((prev) => ({ loading: true, data: prev.data, error: '' }))
    fetchQualitySummary(controller.signal).then(
      (data) => { if (active) setState({ loading: false, data, error: '' }) },
      (error) => {
        if (!active || error?.name === 'AbortError') return
        setState({ loading: false, data: null, error: error?.message || '运营概览加载失败' })
      },
    )
    return () => {
      active = false
      controller.abort()
    }
  }, [retryToken])

  const { loading, data, error } = state

  function toggleReview(key) {
    onSelect?.({ reviewStatus: reviewStatus === key ? '' : key, quality: '' })
  }
  function toggleQuality(key) {
    onSelect?.({ quality: quality === key ? '' : key, reviewStatus: '' })
  }

  return (
    <section className="panel quality-summary" aria-labelledby="quality-summary-title">
      <div className="panel-h">
        <h2 id="quality-summary-title"><IconShield size={16} /> 运营质量概览</h2>
        {data && (
          <span className="quality-summary-total">
            共 {data.total} 场赛事{data.today ? ` · 数据日期 ${data.today}` : ''}
          </span>
        )}
      </div>
      {loading && !data && <p role="status">正在加载运营质量概览…</p>}
      {error && (
        <p role="alert" className="quality-summary-error">
          {error}
          <button type="button" className="btn sm" onClick={() => setRetryToken((n) => n + 1)}>
            <IconRefresh size={13} /> 重试
          </button>
        </p>
      )}
      {data && (
        <>
          <div className="quality-summary-group">
            <h3>审核状态</h3>
            <div className="quality-summary-cards">
              {QUALITY_REVIEW_STATUS_KEYS.map((key) => {
                const label = reviewStatusLabel(key)
                const count = data.reviewStatus[key]
                const active = reviewStatus === key
                return (
                  <button
                    key={key}
                    type="button"
                    className={`quality-card${active ? ' active' : ''}`}
                    aria-pressed={active}
                    aria-label={`${label} ${count} 场，点击筛选赛事列表`}
                    onClick={() => toggleReview(key)}
                  >
                    <span className="quality-card-n">{count}</span>
                    <span className="quality-card-l">{label}</span>
                  </button>
                )
              })}
            </div>
          </div>
          <div className="quality-summary-group">
            <h3>数据质量</h3>
            <div className="quality-summary-cards">
              {QUALITY_METRICS.map((metric) => {
                const count = data[metric.key]
                const active = quality === metric.quality
                return (
                  <button
                    key={metric.key}
                    type="button"
                    className={`quality-card${active ? ' active' : ''}`}
                    aria-pressed={active}
                    aria-label={`${metric.label} ${count} 场，点击筛选赛事列表`}
                    onClick={() => toggleQuality(metric.quality)}
                  >
                    <span className="quality-card-n">{count}</span>
                    <span className="quality-card-l">{metric.label}</span>
                  </button>
                )
              })}
            </div>
          </div>
          {(reviewStatus || quality) && (
            <div className="quality-summary-active" role="status">
              <span>当前筛选：</span>
              {reviewStatus && (
                <span className="chip quality-chip">
                  审核状态：{reviewStatusLabel(reviewStatus)}
                  <button
                    type="button"
                    className="chip-clear"
                    aria-label={`清除审核状态筛选：${reviewStatusLabel(reviewStatus)}`}
                    onClick={() => onClear?.('reviewStatus')}
                  >
                    ×
                  </button>
                </span>
              )}
              {quality && (
                <span className="chip quality-chip">
                  质量指标：{QUALITY_METRICS.find((item) => item.quality === quality)?.label || quality}
                  <button
                    type="button"
                    className="chip-clear"
                    aria-label="清除质量指标筛选"
                    onClick={() => onClear?.('quality')}
                  >
                    ×
                  </button>
                </span>
              )}
            </div>
          )}
        </>
      )}
    </section>
  )
}
