import { useEffect, useRef, useState } from 'react'
import { Glass, TabBar } from 'glisse'
import { IconTrail, IconRunningShoe, IconSearch, IconX } from './Icons'

export default function MobileBottomBar({
  activeType,
  onTypeChange,
  query,
  onQueryChange,
}) {
  const [searchOpen, setSearchOpen] = useState(() => Boolean(query))
  const inputRef = useRef(null)

  useEffect(() => {
    if (searchOpen) {
      const timer = window.setTimeout(() => {
        inputRef.current?.focus()
      }, 180)
      return () => window.clearTimeout(timer)
    }
  }, [searchOpen])

  function handleOpenSearch() {
    setSearchOpen(true)
  }

  function handleCloseSearch() {
    setSearchOpen(false)
    onQueryChange('')
  }

  return (
    <div className="mobile-bottom-wrap">
      <div className={`mobile-bottom-dock${searchOpen ? ' is-searching' : ''}`}>
        <TabBar
          className="mobile-tab-pill"
          aria-label="赛事分类"
          aria-hidden={searchOpen}
          inert={searchOpen}
          value={activeType}
          onValueChange={onTypeChange}
          items={[
            { value: 'trail', label: '越野赛', icon: <IconTrail /> },
            { value: 'marathon', label: '马拉松', icon: <IconRunningShoe /> },
          ]}
        />

        <div className="mobile-search-slot" role="search">
          <Glass variant="regular" tint="rgb(255 240 248 / 0.55)" className="mobile-search-glass" aria-hidden="true" />
          <button
            type="button"
            className="mobile-search-trigger"
            onClick={handleOpenSearch}
            aria-label="展开搜索框"
            aria-expanded={searchOpen}
          >
            <IconSearch size={19} strokeWidth={2.2} />
          </button>

          <input
            ref={inputRef}
            type="search"
            className="mobile-search-input"
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            placeholder="搜索赛事名称、城市或组别…"
            aria-label="搜索赛事关键词"
            tabIndex={searchOpen ? 0 : -1}
          />

          <button
            type="button"
            className="mobile-search-close"
            onClick={handleCloseSearch}
            aria-label="关闭搜索框"
            tabIndex={searchOpen ? 0 : -1}
          >
            <IconX size={14} strokeWidth={2.4} />
          </button>
        </div>
      </div>
    </div>
  )
}
