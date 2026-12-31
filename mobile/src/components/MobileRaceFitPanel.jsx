import { Link } from 'react-router-dom'
import {
  FIT_DISCLAIMER,
  FIT_EMPTY_LINKS,
  FIT_INSUFFICIENT_NOTE,
  FIT_LOADING_TEXT,
  FIT_LOGIN_MESSAGE,
  FIT_NO_TIER_TEXT,
  FIT_REFERENCE_NOTE,
  fitBadgeLabel,
  fitReasonList,
  fitTone,
  raceFitFor,
} from '../raceFitUi'

// 赛事详情「与你的匹配」：口径与 PC CapabilityFitPanel 一致（shared/raceFit.js 单一来源）。
// 未登录显示登录引导；登录后加载/出错按 PC 文案降级（出错仍按现有资料计算）；空/limited 给入口。
export default function MobileRaceFitPanel({
  race,
  groupName = '',
  profile = null,
  results = [],
  loggedIn = false,
  loading = false,
  errorNotice = '',
}) {
  if (!loggedIn) {
    return (
      <section className="mobile-detail-card mobile-fit-panel" aria-labelledby="mobile-fit-title">
        <h2 id="mobile-fit-title" className="mobile-section-title">与你的匹配</h2>
        <p className="mobile-fit-empty">{FIT_LOGIN_MESSAGE}</p>
        <div className="mobile-fit-links">
          <Link className="mobile-btn is-primary" to="/login">登录</Link>
        </div>
      </section>
    )
  }

  if (loading) {
    return (
      <section className="mobile-detail-card mobile-fit-panel" aria-labelledby="mobile-fit-title">
        <h2 id="mobile-fit-title" className="mobile-section-title">与你的匹配</h2>
        <p className="mobile-fit-empty" role="status" aria-live="polite">{FIT_LOADING_TEXT}</p>
      </section>
    )
  }

  const result = raceFitFor({ race, groupName, profile, results, loggedIn: true })
  const availability = result.availability || {}
  const badge = fitBadgeLabel(result)
  const reasons = fitReasonList(result)
  const waiting = result.status === 'empty' || result.status === 'limited'

  return (
    <section className="mobile-detail-card mobile-fit-panel" aria-labelledby="mobile-fit-title">
      <h2 id="mobile-fit-title" className="mobile-section-title">与你的匹配</h2>
      {errorNotice && <p className="mobile-fit-error" role="alert">{errorNotice}</p>}
      {waiting ? (
        <>
          <p className="mobile-fit-empty">{result.message}</p>
          <div className="mobile-fit-links">
            {availability.showProfileLink && (
              <Link className="mobile-btn" to="/profile">{FIT_EMPTY_LINKS.profile}</Link>
            )}
            {availability.showMyRacesLink && (
              <Link className="mobile-btn" to="/my-races">{FIT_EMPTY_LINKS.myRaces}</Link>
            )}
          </div>
        </>
      ) : (
        <>
          <div className="mobile-fit-head">
            {badge ? (
              <span className={`mobile-fit-badge tone-${fitTone(result)}`}>{badge}</span>
            ) : (
              <span className="mobile-fit-badge tone-s">{FIT_NO_TIER_TEXT}</span>
            )}
          </div>
          {result.groupName && (
            <p className="mobile-fit-group-note">按组别「{result.groupName}」评估</p>
          )}
          {reasons.length > 0 && (
            <ul className="mobile-fit-reasons">
              {reasons.map((text, index) => <li key={index}>{text}</li>)}
            </ul>
          )}
          {result.insufficient && <p className="mobile-fit-note">{FIT_INSUFFICIENT_NOTE}</p>}
          {Array.isArray(result.factors) && result.factors.length > 0 && (
            <>
              <h3 className="mobile-fit-subtitle">评估因素</h3>
              <ul className="mobile-fit-factors">
                {result.factors.map((factor, index) => (
                  <li key={index} className="mobile-fit-factor">
                    <span className={`mobile-fit-pill${factor.state === 'skipped' ? ' is-skipped' : ''}`}>
                      {factor.state === 'skipped' ? '已跳过' : '已参考'}
                    </span>
                    <span>{factor.text}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
      <p className="mobile-fit-note">{FIT_DISCLAIMER} {FIT_REFERENCE_NOTE}</p>
    </section>
  )
}
