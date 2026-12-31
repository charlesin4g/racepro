import { dismissNotice, useMyRacesState } from '../myRacesStore'

// 服务端个人赛事操作失败/成功提示（固定在页面上方，所有页面共用）。
export default function MobileSyncNotice() {
  const { notice } = useMyRacesState()
  if (!notice) return null
  const isError = notice.kind === 'error'
  return (
    <div
      className={`mobile-sync-notice${isError ? ' is-error' : ''}`}
      role={isError ? 'alert' : 'status'}
      aria-live={isError ? 'assertive' : 'polite'}
    >
      <span className="mobile-sync-notice-text">{notice.message}</span>
      <button
        type="button"
        className="mobile-sync-notice-close"
        onClick={() => dismissNotice(notice.id)}
      >
        关闭
      </button>
    </div>
  )
}
