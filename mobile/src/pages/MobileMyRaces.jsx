import { useLayoutEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button } from 'glisse'
import MobileRaceCard from '../components/MobileRaceCard'
import MobileBottomBar from '../components/MobileBottomBar'
import { IconBookmark } from '../components/Icons'
import { useSavedRaces } from '../savedRaces'
import { useDocumentTitle } from '../useDocumentTitle'

export default function MobileMyRaces() {
  const saved = useSavedRaces()
  const navigate = useNavigate()
  useDocumentTitle('我的赛事')
  const [expandedId, setExpandedId] = useState(null)

  useLayoutEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' })
  }, [])

  function openDetail(id) {
    navigate(`/races/${id}`, { state: { fromRaceList: true, fromSaved: true } })
  }

  function handleTab(value) {
    if (value === 'saved') return
    navigate(value === 'trail' ? '/' : '/?type=marathon')
  }

  return (
    <div className="mobile-list-page mobile-mine-page">
      <section className="mobile-mine-head">
        <div className="mobile-mine-head-text">
          <h1 className="mobile-mine-title">我的赛事</h1>
          <p className="mobile-mine-sub">
            {saved.length > 0
              ? `已收藏 ${saved.length} 场赛事，保存在这台设备上`
              : '收藏的赛事会保存在这台设备上'}
          </p>
        </div>
        <span className="mobile-mine-count" aria-hidden="true">
          {saved.length}
        </span>
      </section>

      {saved.length === 0 ? (
        <section className="mobile-empty-state mobile-mine-empty">
          <span className="mobile-mine-empty-icon" aria-hidden="true">
            <IconBookmark />
          </span>
          <p className="mobile-mine-empty-title">还没有收藏赛事</p>
          <p className="mobile-mine-empty-hint">
            在赛事卡片或赛事详情里点「收藏」，就能在这里随时回看。
          </p>
          <Button variant="filled" onClick={() => navigate('/')}>
            去发现赛事
          </Button>
        </section>
      ) : (
        <div className="mobile-race-feed">
          {saved.map((race) => (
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

      <MobileBottomBar
        value="saved"
        onValueChange={handleTab}
        onSearchSubmit={(value) =>
          navigate(value.trim() ? `/?q=${encodeURIComponent(value.trim())}` : '/')
        }
      />
    </div>
  )
}
