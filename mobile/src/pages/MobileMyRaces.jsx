import { useEffect, useLayoutEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button } from 'glisse'
import '../mobile-myraces-pb.css'
import MobileRaceCard from '../components/MobileRaceCard'
import MobileMyRaceCard from '../components/MobileMyRaceCard'
import MobileMyRacesPbCard from '../components/MobileMyRacesPbCard'
import MobileBottomBar from '../components/MobileBottomBar'
import MobileConfirmDialog from '../components/MobileConfirmDialog'
import { IconBookmark } from '../components/Icons'
import { request } from '../api'
import { useMobileAuth } from '../auth'
import {
  PB_ERROR_TEXT,
  RESULTS_SUMMARY_PATH,
  normalizeResultsSummary,
} from '../myRacesPb'
import { ROLES } from '../roles'
import { useSavedRaces } from '../savedRaces'
import {
  readRawLocalItems,
  localSnapshotNames,
  shouldOfferMigration,
} from '../myRaces'
import {
  reloadMyRaces,
  removeMyRace,
  retryRaceDetail,
  toggleMyRaceGroup,
  useMyRacesState,
} from '../myRacesStore'
import { useDocumentTitle } from '../useDocumentTitle'

export default function MobileMyRaces() {
  const { session, isLoggedIn, role } = useMobileAuth()
  const localSaved = useSavedRaces()
  const myRaces = useMyRacesState()
  const navigate = useNavigate()
  useDocumentTitle('我的赛事')
  const [expandedId, setExpandedId] = useState(null)
  const [removeTarget, setRemoveTarget] = useState(null)
  const [pbState, setPbState] = useState({ loading: true, summary: null, error: '' })
  const [pbRetry, setPbRetry] = useState(0)

  useLayoutEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' })
  }, [])

  // 仅登录态请求一次个人最佳汇总（GET /api/v1/results/summary）；失败只影响 PB 卡，不阻塞赛事列表。
  useEffect(() => {
    if (session.loading || !isLoggedIn) return undefined
    let active = true
    setPbState((prev) => ({ ...prev, loading: true, error: '' }))
    request(RESULTS_SUMMARY_PATH).then(
      (data) => {
        if (active) setPbState({ loading: false, summary: normalizeResultsSummary(data), error: '' })
      },
      (error) => {
        if (active) {
          setPbState({
            loading: false,
            summary: null,
            error: error?.message || PB_ERROR_TEXT,
          })
        }
      },
    )
    return () => { active = false }
  }, [session.loading, isLoggedIn, pbRetry])

  const localRaw = readRawLocalItems(window.localStorage)
  const localCount = localRaw.length
  const localNames = localSnapshotNames(localRaw)

  function openDetail(id) {
    navigate(`/my-races/${encodeURIComponent(id)}`)
  }

  function handleTab(value) {
    if (value === 'saved') return
    if (value === 'training') {
      navigate('/training')
      return
    }
    navigate(value === 'trail' ? '/' : '/?type=marathon')
  }

  const bottomBar = (
    <MobileBottomBar
      value="saved"
      onValueChange={handleTab}
      onSearchSubmit={(value) =>
        navigate(value.trim() ? `/?q=${encodeURIComponent(value.trim())}` : '/')
      }
    />
  )

  if (session.loading) {
    return (
      <section className="mobile-empty-state" role="status">
        <h1 className="mobile-sr-only">我的赛事</h1>
        正在检查登录状态…
      </section>
    )
  }

  if (isLoggedIn && role !== ROLES.RUNNER && role !== ROLES.ADMIN) {
    return (
      <section className="mobile-empty-state" role="alert">
        <h1>角色不符</h1>
        <p>当前账号角色不能使用我的赛事，请用跑者账号登录。</p>
        <div className="mobile-auth-foot">
          <button type="button" className="mobile-retry-btn" onClick={() => navigate('/login')}>登录</button>
        </div>
      </section>
    )
  }

  // 未登录：保留本地收藏（racepro:my-races:v1）行为，并明确标示「未同步」。
  if (!isLoggedIn) {
    return (
      <div className="mobile-list-page mobile-mine-page">
        <section className="mobile-mine-head">
          <div className="mobile-mine-head-text">
            <div className="mobile-mine-title-row">
              <h1 className="mobile-mine-title">我的赛事</h1>
              <span className="mobile-sync-badge is-local">未同步</span>
            </div>
            <p className="mobile-mine-sub">
              {localSaved.length > 0
                ? `本地收藏 ${localSaved.length} 场，仅保存在这台设备，未同步到账号`
                : '本地收藏仅保存在这台设备，未同步到账号'}
            </p>
          </div>
          <span className="mobile-mine-count" aria-hidden="true">
            {localSaved.length}
          </span>
        </section>

        <section className="mobile-sync-banner" aria-label="未同步说明">
          <p className="mobile-sync-banner-title">未同步到账号</p>
          <p className="mobile-sync-banner-text">
            当前未登录，收藏只保存在这台设备，换设备或清除浏览器数据后会丢失。登录后可加入账号下的个人赛事，并勾选实际参加的组别。
          </p>
          <div className="mobile-sync-banner-actions">
            <button type="button" className="mobile-btn is-primary" onClick={() => navigate('/login')}>
              登录并同步
            </button>
            <button type="button" className="mobile-btn" onClick={() => navigate('/register')}>
              注册跑者账号
            </button>
          </div>
        </section>

        {localSaved.length === 0 ? (
          <section className="mobile-empty-state mobile-mine-empty">
            <span className="mobile-mine-empty-icon" aria-hidden="true">
              <IconBookmark />
            </span>
            <p className="mobile-mine-empty-title">还没有收藏赛事</p>
            <p className="mobile-mine-empty-hint">
              在赛事卡片或赛事详情里点「收藏」，就能在这里随时回看；当前为未同步的本地收藏。
            </p>
            <Button variant="filled" onClick={() => navigate('/')}>
              去发现赛事
            </Button>
          </section>
        ) : (
          <div className="mobile-race-feed">
            {localSaved.map((race) => (
              <MobileRaceCard
                key={race.id}
                race={race}
                showType
                expanded={expandedId === race.id}
                onToggle={(id) => setExpandedId((previous) => (previous === id ? null : id))}
                onOpenDetail={openDetail}
              />
            ))}
          </div>
        )}

        {bottomBar}
      </div>
    )
  }

  // 已登录（runner / admin）：读写服务端 /api/v1/me/races。
  const { items, details, loading, loaded, loadError, pending, migrationStatus } = myRaces
  const migrationPending = shouldOfferMigration({
    migrated: migrationStatus?.migrated,
    localCount,
  })
  const removeTargetTitle = removeTarget
    ? details[removeTarget.raceId]?.race?.name || localNames[removeTarget.raceId] || removeTarget.raceId
    : ''

  return (
    <div className="mobile-list-page mobile-mine-page">
      <section className="mobile-mine-head">
        <div className="mobile-mine-head-text">
          <div className="mobile-mine-title-row">
            <h1 className="mobile-mine-title">我的赛事</h1>
            <span className="mobile-sync-badge is-synced">已同步</span>
          </div>
          <p className="mobile-mine-sub">
            {items.length > 0
              ? `已同步到账号 · ${items.length} 场赛事`
              : '个人赛事保存在账号下，换设备登录后仍可管理'}
          </p>
        </div>
        <span className="mobile-mine-count" aria-hidden="true">
          {items.length}
        </span>
      </section>

      <MobileMyRacesPbCard
        loading={pbState.loading}
        summary={pbState.summary}
        error={pbState.error}
        myRaceIds={items.map((item) => item.raceId)}
        onRetry={() => setPbRetry((value) => value + 1)}
      />

      {migrationPending && (
        <section className="mobile-migration-banner" aria-label="本地数据迁移提示">
          <div className="mobile-migration-banner-text">
            <p className="mobile-migration-banner-title">
              发现 {localCount} 条本地旧记录
            </p>
            <p>
              这台设备上还有未同步到账号的本地旧记录。迁移前需先备份，冲突时以服务端最新数据为准。
            </p>
          </div>
          <button
            type="button"
            className="mobile-btn is-primary"
            onClick={() => navigate('/data-migration')}
          >
            去迁移
          </button>
        </section>
      )}

      {loadError && items.length > 0 && (
        <div className="mobile-inline-alert" role="alert">
          <span>刷新失败，已显示上次加载的列表：{loadError}</span>
          <button type="button" className="mobile-retry-btn" onClick={() => reloadMyRaces()}>
            重试
          </button>
        </div>
      )}

      {(loading || !loaded) && items.length === 0 && !loadError ? (
        <section className="mobile-empty-state" role="status">
          正在加载我的赛事…
        </section>
      ) : loadError && items.length === 0 ? (
        <section className="mobile-empty-state" role="alert">
          <p>{loadError}</p>
          <button type="button" className="mobile-retry-btn" onClick={() => reloadMyRaces()}>
            重新加载
          </button>
        </section>
      ) : items.length === 0 ? (
        <section className="mobile-empty-state mobile-mine-empty">
          <span className="mobile-mine-empty-icon" aria-hidden="true">
            <IconBookmark />
          </span>
          <p className="mobile-mine-empty-title">还没有加入任何赛事</p>
          <p className="mobile-mine-empty-hint">
            在赛事卡片或赛事详情里点「收藏 / 加入我的赛事」，就能在这里勾选实际参加的组别并跨设备同步。
          </p>
          <Button variant="filled" onClick={() => navigate('/')}>
            去发现赛事
          </Button>
        </section>
      ) : (
        <div className="mobile-race-feed">
          {items.map((record) => (
            <MobileMyRaceCard
              key={record.raceId}
              record={record}
              detail={details[record.raceId] || { status: 'idle' }}
              fallbackName={localNames[record.raceId]}
              expanded={expandedId === record.raceId}
              pending={Boolean(pending[record.raceId])}
              onToggle={(id) => setExpandedId((previous) => (previous === id ? null : id))}
              onOpenDetail={openDetail}
              onRemoveRequest={(target) => setRemoveTarget(target)}
              onToggleGroup={(name, checked) => toggleMyRaceGroup(record.raceId, name, checked)}
              onRetryDetail={retryRaceDetail}
            />
          ))}
        </div>
      )}

      <span className="mobile-sr-only" role="status">
        {loading && items.length > 0 ? '正在刷新我的赛事…' : ''}
      </span>

      <MobileConfirmDialog
        open={Boolean(removeTarget)}
        title="移除我的赛事？"
        description={
          removeTarget
            ? `将移除「${removeTargetTitle}」。仅移除个人赛事记录，已填写的成绩记录、赛事照片与训练记录都会保留，之后仍可重新加入。`
            : ''
        }
        confirmLabel="移除"
        danger
        onCancel={() => setRemoveTarget(null)}
        onConfirm={() => {
          const target = removeTarget
          setRemoveTarget(null)
          if (target) removeMyRace(target.raceId)
        }}
      />

      {bottomBar}
    </div>
  )
}
