// /races 筛选栏的对比模式入口：默认显示「开始对比」，进入模式后同一按钮显示「退出对比」。
// 退出只切换模式，不清空 compareStore 中已选的赛事。
export default function CompareModeToggle({ compareMode = false, onToggle = null }) {
  return (
    <button
      type="button"
      className={`compare-mode-toggle${compareMode ? ' on' : ''}`}
      aria-pressed={compareMode}
      onClick={() => onToggle?.()}
    >
      {compareMode ? '退出对比' : '开始对比'}
    </button>
  )
}
