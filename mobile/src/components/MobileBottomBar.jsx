import { useEffect, useRef, useState } from 'react'
import { IconMountain, IconRunner, IconSearch, IconX } from './Icons'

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
        <nav
          className="mobile-tab-pill"
          aria-label="赛事分类"
          aria-hidden={searchOpen}
        >
          <button
            type="button"
            className={`mobile-tab-btn${activeType === 'trail' ? ' active' : ''}`}
            onClick={() => onTypeChange('trail')}
            aria-pressed={activeType === 'trail'}
            tabIndex={searchOpen ? -1 : 0}
          >
            <IconMountain size={16} strokeWidth={2.2} />
            <span>越野赛</span>
          </button>
          <button
            type="button"
            className={`mobile-tab-btn${activeType === 'marathon' ? ' active' : ''}`}
            onClick={() => onTypeChange('marathon')}
            aria-pressed={activeType === 'marathon'}
            tabIndex={searchOpen ? -1 : 0}
          >
            <IconRunner size={16} strokeWidth={2.2} />
            <span>马拉松</span>
          </button>
        </nav>

        <div className="mobile-search-slot" role="search">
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
