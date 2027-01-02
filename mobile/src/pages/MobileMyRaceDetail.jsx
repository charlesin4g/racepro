import { useEffect, useLayoutEffect, useState } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom'
import '../mobile-race-detail.css'
import MobileConfirmDialog from '../components/MobileConfirmDialog'
import MobileRaceGearChecklist from '../components/MobileRaceGearChecklist'
import MobileRaceHero from '../components/MobileRaceHero'
import MobileRacePhotosPanel from '../components/MobileRacePhotosPanel'
import MobileRacePrepPanel from '../components/MobileRacePrepPanel'
import MobileRaceResultsPanel from '../components/MobileRaceResultsPanel'
import MobileRaceStatsPanel from '../components/MobileRaceStatsPanel'
import { useMobileAuth } from '../auth'
import {
  addMyRace,
  ensureRaceDetail,
  reloadMyRaces,
  removeMyRace,
  retryRaceDetail,
  toggleMyRaceGroup,
  useMyRacesState,
} from '../myRacesStore'
import { normalizeGroups } from '../raceDetail'
import { ROLES } from '../roles'
import { useDocumentTitle } from '../useDocumentTitle'

// 个人赛事详情（/my-races/:raceId）：Hero、我的成绩（含导入/GPX/PB/心得）、同场分布、
// 强制装备清单、赛前 4 周训练、赛事照片。未登录直接跳转登录页，不发出任何个人域请求。
export default function MobileMyRaceDetail() {
  const { raceId = '' } = useParams()
  const navigate = useNavigate()
  const { session, isLoggedIn, role } = useMobileAuth()
  const myRaces = useMyRacesState()
  const [removeOpen, setRemoveOpen] = useState(false)

  const record = myRaces.items.find((item) => item.raceId === raceId) || null
  const detail = myRaces.details[raceId] || { status: 'idle' }
  const race = detail.status === 'ready' ? detail.race : null
  const selectedGroups = normalizeGroups(record?.selectedGroups || [])

  useDocumentTitle(race?.name || '我的赛事详情')

  useLayoutEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' })
  }, [raceId])

  useEffect(() => {
    setRemoveOpen(false)
  }, [raceId])

  // 登录后才请求赛事详情；未登录时不会发出任何个人域请求。
  useEffect(() => {
    if (session.loading || !isLoggedIn) return
    if (!myRaces.loaded) return
    ensureRaceDetail(raceId)
  }, [session.loading, isLoggedIn, raceId, myRaces.loaded])

  function handleRemoveConfirm() {
    setRemoveOpen(false)
    navigate('/my-races')
    removeMyRace(raceId)
  }

  if (session.loading) {
    return (
      <section className="mobile-empty-state" role="status" aria-label="个人赛事详情">
        <h1 className="mobile-sr-only">个人赛事详情</h1>
        正在检查登录状态…
      </section>
    )
  }

  if (!isLoggedIn) return <Navigate to="/login" replace />

  if (role !== ROLES.RUNNER && role !== ROLES.ADMIN) {
    return (
      <section className="mobile-empty-state" role="alert" aria-label="个人赛事详情">
        <h1>角色不符</h1>
        <p>当前账号角色不能使用我的赛事，请用跑者账号登录。</p>
        <div className="mobile-auth-foot">
          <button type="button" className="mobile-retry-btn" onClick={() => navigate('/login')}>
            登录
          </button>
        </div>
      </section>
    )
  }

  if (!record) {
    if (myRaces.loadError) {
      return (
        <section className="mobile-empty-state" role="alert" aria-label="个人赛事详情">
          <h1>我的赛事加载失败</h1>
          <p>{myRaces.loadError}</p>
          <div className="mobile-auth-foot">
            <button type="button" className="mobile-retry-btn" onClick={() => reloadMyRaces()}>
              重新加载
            </button>
            <Link className="mobile-btn" to="/my-races">返回我的赛事</Link>
          </div>
        </section>
      )
    }
    if (myRaces.loading || !myRaces.loaded || detail.status === 'loading' || detail.status === 'idle') {
      return (
        <section className="mobile-empty-state" role="status" aria-label="个人赛事详情">
          <h1 className="mobile-sr-only">个人赛事详情</h1>
          正在加载我的赛事…
        </section>
      )
    }
    if (!race) {
      return (
        <section className="mobile-empty-state" aria-label="个人赛事详情">
          <h1>未找到这场赛事</h1>
          <p>这场赛事还没有加入「我的赛事」。请先在赛事详情页点击「加入我的赛事」。</p>
          {detail.status === 'error' && detail.message && (
            <p className="mobile-myrace-detail-error" role="alert">{detail.message}</p>
          )}
          <div className="mobile-auth-foot">
            <Link className="mobile-btn is-primary" to="/my-races">返回我的赛事</Link>
            <Link className="mobile-btn" to={`/races/${encodeURIComponent(raceId)}`}>
              查看公共赛事详情
            </Link>
            {detail.status === 'error' && (
              <button
                type="button"
                className="mobile-retry-btn"
                onClick={() => retryRaceDetail(raceId)}
              >
                重新加载赛事信息
              </button>
            )}
          </div>
        </section>
      )
    }
  }

  return (
    <div
      className="mobile-detail-page mobile-race-detail-page"
      role="region"
      aria-label="个人赛事详情"
    >
      <MobileRaceHero
        raceId={raceId}
        race={race}
        detail={detail}
        record={record}
        pending={myRaces.pending[raceId] || ''}
        onRemoveRequest={() => setRemoveOpen(true)}
        onJoin={() => addMyRace(race || raceId)}
        onToggleGroup={(name, checked) => toggleMyRaceGroup(raceId, name, checked)}
        onRetryDetail={() => retryRaceDetail(raceId)}
      />
      <MobileRaceResultsPanel
        key={raceId}
        raceId={raceId}
        race={race}
        selectedGroups={selectedGroups}
        myRaceIds={myRaces.items.map((item) => item.raceId)}
        onLogin={() => navigate('/login')}
      />
      <MobileRaceStatsPanel raceId={raceId} group={selectedGroups[0] || ''} />
      <MobileRaceGearChecklist raceId={raceId} groups={selectedGroups} />
      <MobileRacePrepPanel raceDate={race?.date || ''} />
      <MobileRacePhotosPanel raceId={raceId} />
      <MobileConfirmDialog
        open={removeOpen}
        title="移除我的赛事？"
        description={`将移除「${race?.name || raceId}」。仅移除个人赛事记录，已填写的成绩记录、赛事照片与训练记录都会保留，之后仍可重新加入。`}
        confirmLabel="移除"
        danger
        onCancel={() => setRemoveOpen(false)}
        onConfirm={handleRemoveConfirm}
      />
    </div>
  )
}
