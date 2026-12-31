import { Link } from 'react-router-dom'
import {
  FIT_DISCLAIMER,
  FIT_REFERENCE_NOTE,
  summarizeRaceFit,
} from '../data/raceFit.js'

// 适配度标签 + 依据列表（卡片/详情共用）。空态给引导链接，只使用允许的四个入口。
export function FitSummary({ result, compact = false }) {
  if (!result) return null
  if (result.status === 'login' || result.status === 'empty') {
    return (
      <div className="fit-empty" role="note">
        <p>{compact ? '填写 ITRA 或记录完赛成绩后，可查看参考适配。' : result.message}</p>
        {!compact && (
          <p className="fit-empty-links">
            {result.availability?.showProfileLink && <Link className="btn sm" to="/profile">去个人中心填写 ITRA</Link>}
            {result.availability?.showMyRacesLink && <Link className="btn sm" to="/#my-races">去我的赛事记录成绩</Link>}
          </p>
        )}
      </div>
    )
  }
  const reasons = result.shortReasons || result.reasons.slice(0, 3).map((item) => item.text)
  const hasTier = result.status === 'ok' && result.tier.key !== 'none'
  return (
    <div className="fit-summary">
      {hasTier ? (
        <span className={`badge fit-badge fit-tier-${result.tier.key}`}>
          参考适配 · {result.tier.label}
        </span>
      ) : (
        <span className="badge fit-badge fit-tier-none">数据不足，暂未给出参考适配</span>
      )}
      {!compact && result.groupName && (
        <p className="fit-group-note">按组别「{result.groupName}」评估</p>
      )}
      {reasons.length > 0 && (
        <ul className="fit-reasons">
          {reasons.map((text, index) => <li key={index}>{text}</li>)}
        </ul>
      )}
      {result.insufficient && <p className="fit-note">样本不足，结果仅供参考。</p>}
      {compact ? (
        <p className="fit-note">{FIT_REFERENCE_NOTE}</p>
      ) : (
        <p className="fit-note">{FIT_DISCLAIMER} {FIT_REFERENCE_NOTE}</p>
      )}
    </div>
  )
}

// 赛事详情「与你的匹配」面板：因素明细、跳过维度标注、参赛要求原文展示（不做资格判断）。
export default function CapabilityFitPanel({ race, profile, results, loggedIn, loading = false, error = '', onLogin = null, groupName = '' }) {
  if (!loggedIn) {
    return (
      <section className="panel fit-panel" aria-labelledby="fit-panel-title">
        <h2 id="fit-panel-title">与你的匹配</h2>
        <p className="fit-empty">登录后可查看按你的水平给出的参考适配。</p>
        {onLogin && (
          <button type="button" className="btn" onClick={onLogin}>登录</button>
        )}
      </section>
    )
  }
  if (loading) {
    return (
      <section className="panel fit-panel" aria-labelledby="fit-panel-title">
        <h2 id="fit-panel-title">与你的匹配</h2>
        <p role="status" aria-live="polite">正在读取你的成绩并计算参考适配…</p>
      </section>
    )
  }
  if (error) {
    return (
      <section className="panel fit-panel" aria-labelledby="fit-panel-title">
        <h2 id="fit-panel-title">与你的匹配</h2>
        <p className="field-error" role="alert">成绩记录加载失败，暂无法计算参考适配：{error}</p>
      </section>
    )
  }
  const selectedGroup = groupName
    ? (Array.isArray(race?.groups) ? race.groups : []).find((item) => String(item?.name ?? '').trim() === String(groupName).trim()) || null
    : null
  const result = summarizeRaceFit({ race, group: selectedGroup, profile, results, loggedIn })
  const requirement = result.requirement
  return (
    <section className="panel fit-panel" aria-labelledby="fit-panel-title">
      <h2 id="fit-panel-title">与你的匹配</h2>
      {result.status === 'login' || result.status === 'empty' ? (
        <FitSummary result={result} />
      ) : (
        <>
          <FitSummary result={result} compact />
          {result.groupName && <p className="fit-group-note">按组别「{result.groupName}」评估</p>}
          <h3 className="fit-subtitle">评估因素</h3>
          <ul className="fit-factors">
            {result.factors.map((factor, index) => (
              <li key={index} className={`fit-factor fit-factor-${factor.state}`}>
                <span className={`pill ${factor.state === 'skipped' ? 's' : factor.band === 'beyond' || factor.band === 'hard' || factor.band === 'low' || factor.band === 'new' ? 'a' : 'g'}`}>
                  {factor.state === 'skipped' ? '已跳过' : '已参考'}
                </span>
                <span>{factor.text}</span>
              </li>
            ))}
          </ul>
          {requirement && (
            <>
              <h3 className="fit-subtitle">参赛要求（官方原文）</h3>
              {requirement.qualifying && <p className="fit-requirement">{requirement.qualifying}</p>}
              {requirement.description && <p className="fit-requirement">{requirement.description}</p>}
              <p className="fit-note">以上为官方原文展示，是否满足报名资格请以主办方公告为准。</p>
            </>
          )}
          <p className="fit-note">{FIT_DISCLAIMER}</p>
        </>
      )}
    </section>
  )
}
