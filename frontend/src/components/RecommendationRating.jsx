export default function RecommendationRating({ value = 0, stamp = false }) {
  const stars = Math.max(0, Math.min(5, Number(value) || 0))
  if (!stars) return null
  const recommended = stamp && stars === 5
  return (
    <div
      className="recommendation-rating"
      aria-label={`推荐星级 ${stars} 星${recommended ? '，小雷推荐' : ''}`}
    >
      <span className="recommendation-stars" aria-hidden="true">
        {'★'.repeat(stars)}
      </span>
      {recommended && (
        <span className="recommendation-stamp" aria-hidden="true">
          小雷推荐
        </span>
      )}
    </div>
  )
}
