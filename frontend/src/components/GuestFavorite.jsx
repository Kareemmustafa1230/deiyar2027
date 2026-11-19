import { Star } from 'lucide-react'
import { useLang } from '../lib/i18n'
import { isGuestFavorite } from '../lib/ratings'

const RATING_SCALE = 10
const STARS = [1, 2, 3, 4, 5]

export function Laurel({ flip, filled, className = 'h-14 w-8' }) {
  return (
    <svg viewBox="0 0 30 54" className={`shrink-0 ${className} ${flip ? '-scale-x-100' : ''}`} fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
      <path d="M21 51C12 42 9 27 15 8" fill="none" />
      <ellipse cx="17.5" cy="8" rx="3.4" ry="6.5" transform="rotate(18 17.5 8)" />
      <ellipse cx="7" cy="19" rx="3.2" ry="6.5" transform="rotate(-24 7 19)" />
      <ellipse cx="20" cy="22" rx="3.2" ry="6.5" transform="rotate(38 20 22)" />
      <ellipse cx="6.5" cy="32" rx="3.2" ry="6.5" transform="rotate(-42 6.5 32)" />
      <ellipse cx="22" cy="35" rx="3.2" ry="6.5" transform="rotate(52 22 35)" />
      <ellipse cx="11" cy="44" rx="3.2" ry="6.5" transform="rotate(-62 11 44)" />
    </svg>
  )
}

/** Five stars filled in proportion to a score out of 10. */
export function RatingStars({ rating }) {
  const row = (className) => <span className="flex w-max gap-0.5">{STARS.map((s) => <Star key={s} className={`size-3.5 ${className}`} />)}</span>
  return (
    <span className="relative inline-block align-middle" aria-hidden="true">
      {row('fill-black/10 text-black/10')}
      <span className="absolute inset-y-0 start-0 overflow-hidden" style={{ width: `${(rating / RATING_SCALE) * 100}%` }}>{row('fill-ink text-ink')}</span>
    </span>
  )
}

/** Highlight shown on a property page when guests rated it 9 or higher out of 10. */
export default function GuestFavorite({ rating, reviewsCount }) {
  const { t, num } = useLang()
  if (!isGuestFavorite(rating, reviewsCount)) return null
  return (
    <section className="mb-6 flex flex-col gap-4 rounded-3xl border border-black/10 bg-white p-5 sm:flex-row sm:items-center sm:gap-6 sm:px-7">
      <div className="flex shrink-0 items-center justify-center gap-1.5 text-ink">
        <Laurel />
        <div className="text-center text-lg font-bold leading-6">{t('مفضّل', 'Guest')}<br />{t('لدى الضيوف', 'favorite')}</div>
        <Laurel flip />
      </div>
      <p className="min-w-0 flex-1 text-center font-medium leading-7 text-ink/80 sm:text-start">{t('من أكثر الأماكن التي أحبها الضيوف على ديار', 'One of the most loved places on Diyar')}</p>
      <div className="flex shrink-0 items-center justify-center">
        <div className="px-5 text-center">
          <div className="text-2xl font-bold leading-8">{num(rating.toFixed(1))}</div>
          <RatingStars rating={rating} />
        </div>
        <a href="#reviews" className="border-s border-black/10 px-5 text-center transition hover:text-brand-700">
          <div className="text-2xl font-bold leading-8">{num(reviewsCount)}</div>
          <div className="text-xs text-ink/60">{t('تقييم', reviewsCount === 1 ? 'review' : 'reviews')}</div>
        </a>
      </div>
    </section>
  )
}
