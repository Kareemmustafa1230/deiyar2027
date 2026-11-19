import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { useSearchParams } from 'react-router-dom'
import { CalendarRange, Check, ChevronLeft, ChevronRight, Clock, Lock, Pencil, Plus, RotateCcw, SlidersHorizontal, Tag, Trash2, Unlock, X, Zap } from 'lucide-react'
import { Confirm, Img, Modal, Spinner } from '../../components/ui'
import { EmptyRow, Loadable, Pill, errorText } from '../../components/kit'
import Select from '../../components/Select'
import { addDays, iso, parse } from '../../components/DateRange'
import { api } from '../../lib/api'
import { useFetch, useToast } from '../../lib/store'
import { useLang } from '../../lib/i18n'

const WEEKDAYS = [['أحد', 'Sun'], ['اثنين', 'Mon'], ['ثلاثاء', 'Tue'], ['أربعاء', 'Wed'], ['خميس', 'Thu'], ['جمعة', 'Fri'], ['سبت', 'Sat']]
const WEEKEND_START = 4
const PRICE_INPUT = '[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none'
const r2 = (v) => Math.round(v * 100) / 100

/** Keeps dialogs opened from the sticky pricing panel above the page header and sidebar. */
const AbovePage = ({ children }) => createPortal(children, document.body)

/** What one night at `price` means for each side, using the platform's current fee settings. */
export function breakdown(price, fees) {
  const fee = r2((price * fees.serviceFeePercent) / 100)
  const vat = r2(((price + fee) * fees.vatPercent) / 100)
  const commission = r2((price * fees.hostCommissionPercent) / 100)
  return { price, fee, vat, guest: r2(price + fee + vat), commission, platform: r2(fee + commission), net: r2(price - commission) }
}

function Breakdown({ price, fees, compact }) {
  const { t, money } = useLang()
  const b = breakdown(price, fees)
  const row = (k, v, cls = '') => <div className={`flex items-baseline justify-between gap-3 ${cls}`}><span className="opacity-70">{k}</span><span className="whitespace-nowrap font-semibold tabular-nums">{v}</span></div>
  return (
    <div className={`space-y-1 ${compact ? 'text-xs' : 'text-sm'}`}>
      {row(t('سعر الليلة', 'Nightly price'), money(b.price))}
      {row(compact ? t('يدفع الضيف', 'Guest pays') : t('يدفع الضيف (مع الرسوم والضريبة)', 'Guest pays (with fee & VAT)'), money(b.guest))}
      {row(t('عمولة المنصة', 'Platform commission'), money(b.platform))}
      {row(t('صافي ربحك', 'Your net'), money(b.net), 'text-mint')}
      {!compact && <p className="pt-1 text-[11px] opacity-60">{t(`يدفع الضيف رسوم خدمة ${fees.serviceFeePercent}% وضريبة ${fees.vatPercent}%، وتبلغ عمولة المنصة ${fees.hostCommissionPercent}%`, `Guest fee ${fees.serviceFeePercent}% · VAT ${fees.vatPercent}% · host commission ${fees.hostCommissionPercent}%`)}</p>}
    </div>
  )
}

function WeekdayPicker({ value, onChange }) {
  const { t } = useLang()
  return (
    <div className="flex flex-wrap gap-1.5">
      {WEEKDAYS.map((w, i) => <button key={i} type="button" className={`chip !px-2.5 !py-1 text-xs ${value.includes(i) ? 'chip-on' : ''}`} onClick={() => onChange(value.includes(i) ? value.filter((x) => x !== i) : [...value, i])}>{t(...w)}</button>)}
      <button type="button" className="text-xs text-brand-700" onClick={() => onChange([4, 5, 6])}>{t('نهاية الأسبوع', 'Weekend')}</button>
    </div>
  )
}


const SOURCE_STRIP = { custom: 'bg-gold', season: 'bg-violet-500', weekday: 'bg-brand-300' }

function MonthGrid({ data, month, range, onPick }) {
  const { t, num, money, date } = useLang()
  const [tip, setTip] = useState(null)
  const today = iso(new Date())
  const [lo, hi] = range
  const days = data.days
  return (
    <div className="@container/month" onMouseLeave={() => setTip(null)}>
      <div className="grid grid-cols-7 border-b border-black/5 pb-2 text-center text-xs font-semibold text-ink/40">{WEEKDAYS.map((w) => <div key={w[1]}>{t(...w)}</div>)}</div>
      <div className="mt-2 grid grid-cols-7 gap-px overflow-hidden rounded-2xl border border-black/[0.06] bg-black/[0.06]">
        {days.map((day, i) => {
          const inMonth = parse(day.date).getMonth() === month.getMonth()
          const past = day.date < today
          const picked = lo && day.date >= lo && day.date <= hi
          const edge = picked && (day.date === lo || day.date === hi)
          const b = day.booking
          // A booking is drawn as one bar across its nights; it is rounded where the stay (or the week row) starts and ends.
          const prevSame = i % 7 !== 0 && days[i - 1]?.booking?.id === b?.id
          const nextSame = i % 7 !== 6 && days[i + 1]?.booking?.id === b?.id
          return (
            <button key={day.date} type="button" disabled={past || !inMonth} onClick={() => onPick(day.date)}
              onMouseEnter={(e) => !past && inMonth && setTip({ day, rect: e.currentTarget.getBoundingClientRect() })}
              className={`group relative flex h-20 flex-col justify-between p-2 text-start transition sm:h-[104px] sm:p-2.5
                ${!inMonth ? 'bg-sand/60' : past ? 'cursor-default bg-sand/60' : edge ? 'bg-brand-600 text-white' : picked ? 'bg-brand-100' : 'bg-white hover:bg-brand-50/70'}
                ${day.blocked && !b && !picked && inMonth && !past ? 'bg-[repeating-linear-gradient(135deg,#0000000d_0_2px,transparent_2px_9px)]' : ''}`}>
              {inMonth && !past && !b && SOURCE_STRIP[day.source] && !picked && <span className={`absolute inset-x-0 top-0 h-[3px] ${SOURCE_STRIP[day.source]}`} />}
              <div className="flex items-start justify-between gap-1">
                <span className={`text-[13px] font-semibold ${!inMonth ? 'text-ink/20' : past ? 'text-ink/30' : ''} ${day.date === today ? 'grid size-6 place-items-center rounded-full bg-brand-500 text-white' : ''}`}>{num(parse(day.date).getDate())}</span>
                {inMonth && !past && !b && (day.blocked ? <Lock className={`size-3.5 ${edge ? 'text-white' : 'text-ink/45'}`} />
                  : day.discountPercent > 0 ? <span className="rounded-md bg-coral px-1.5 py-0.5 text-[10px] font-bold leading-none text-white">-{num(day.discountPercent)}%</span> : null)}
              </div>
              {b && inMonth && (
                <span className={`absolute top-1/2 z-10 flex h-7 -translate-y-1/2 items-center overflow-hidden bg-gradient-to-l from-brand-500 to-brand-700 px-2 text-[11px] font-medium text-white shadow-sm
                  ${prevSame ? '-start-px' : 'start-1.5 rounded-s-full'} ${nextSame ? '-end-px' : 'end-1.5 rounded-e-full'}`}>
                  {(b.first || !prevSame) && <span className="truncate">{b.guest}</span>}
                </span>
              )}
              {inMonth && !past && !b && (
                <div className="leading-tight">
                  {day.discountPercent > 0 && <div className={`text-[10px] line-through ${edge ? 'text-white/60' : 'text-ink/35'}`}>{num(Math.round(day.beforeDiscount))}</div>}
                  <div className={`font-bold tabular-nums ${day.blocked ? 'text-ink/35 line-through' : ''} text-[13px] sm:text-[15px]`}>
                    {num(Math.round(day.price))}<span className={`ms-0.5 hidden text-[10px] font-medium @[38rem]/month:inline ${edge ? 'text-white/70' : 'text-ink/40'}`}>{t('ر.س', 'SAR')}</span>
                  </div>
                </div>
              )}
            </button>
          )
        })}
      </div>
      {tip && !tip.day.booking && (
        <div className="pointer-events-none fixed z-[1500] w-72 rounded-2xl border border-white/10 bg-brand-900/95 p-3.5 text-white shadow-float backdrop-blur"
          style={{ top: Math.min(tip.rect.bottom + 8, window.innerHeight - 200), left: Math.min(Math.max(8, tip.rect.left + tip.rect.width / 2 - 144), window.innerWidth - 296) }}>
          <div className="mb-2.5 flex items-center justify-between text-xs">
            <b>{date(tip.day.date, { weekday: 'long', day: 'numeric', month: 'long' })}</b>
            <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px]">{tip.day.blocked ? t('مغلق', 'Closed') : tip.day.custom ? t('سعرك الخاص', 'Custom') : tip.day.season || (tip.day.source === 'weekday' ? t('سعر اليوم بالأسبوع', 'Weekday price') : t('سعرك الأساسي', 'Base price'))}</span>
          </div>
          {tip.day.discountPercent > 0 && <div className="mb-2 rounded-lg bg-coral/90 px-2 py-1 text-[11px]">{tip.day.discount}: -{tip.day.discountPercent}% ({t('بدل', 'instead of')} {money(tip.day.beforeDiscount)})</div>}
          <Breakdown price={tip.day.price} fees={data.fees} compact />
        </div>
      )}
    </div>
  )
}

function Legend() {
  const { t } = useLang()
  const dot = (cls, label) => <span className="flex items-center gap-1.5"><span className={`h-2 w-4 rounded-full ${cls}`} />{label}</span>
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-ink/55">
      {dot('bg-brand-300', t('سعر اليوم بالأسبوع', 'Weekday price'))}
      {dot('bg-violet-500', t('موسم', 'Season'))}
      {dot('bg-gold', t('سعر مخصص لليلة', 'Custom night'))}
      {dot('bg-gradient-to-l from-brand-500 to-brand-700', t('محجوز', 'Booked'))}
      <span className="flex items-center gap-1.5"><span className="h-3 w-4 rounded bg-[repeating-linear-gradient(135deg,#00000026_0_2px,transparent_2px_5px)]" />{t('مغلق', 'Closed')}</span>
      <span className="flex items-center gap-1.5"><span className="rounded bg-coral px-1 text-[9px] font-bold text-white">%</span>{t('خصم مفعّل', 'Live discount')}</span>
    </div>
  )
}

function WeeklyPrices({ propertyId, fees, onChanged }) {
  const { t, money } = useLang()
  const toast = useToast()
  const st = useFetch(`/api/host/properties/${propertyId}/weekday-prices`, [propertyId])
  const [vals, setVals] = useState(null)
  const [quick, setQuick] = useState({ week: '', weekend: '' })
  const [busy, setBusy] = useState(false)
  const v = vals || (st.data ? st.data.prices.map((x) => (x == null ? '' : String(x))) : null)
  const fill = (idx, val) => setVals(v.map((x, k) => (idx.includes(k) ? val : x)))
  const save = async () => {
    setBusy(true)
    try {
      await api.put(`/api/host/properties/${propertyId}/weekday-prices`, { prices: v.map((x) => (x === '' ? null : +x)) })
      toast(t('تم حفظ أسعار الأسبوع، وستُطبَّق كل أسبوع', 'Weekly prices saved; they apply every week')); setVals(null); st.reload(); onChanged()
    } catch (e) { toast(errorText(e, t), 'error') } finally { setBusy(false) }
  }
  return (
    <Loadable state={st}>
      {(d) => (
        <div>
          <p className="text-xs leading-5 text-ink/55">{t('حدد سعرًا لكل يوم مرة واحدة، وسيتكرر كل أسبوع. اليوم الفارغ يأخذ سعرك الأساسي', 'Set each day once and it repeats every week. Empty days use your base price')} ({money(d.basePrice)}).</p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            {[['week', [0, 1, 2, 3], t('أحد – أربعاء', 'Sun – Wed')], ['weekend', [4, 5, 6], t('خميس – سبت', 'Thu – Sat')]].map(([k, idx, label]) => (
              <div key={k} className="min-w-0 rounded-xl bg-sand p-2">
                <div className="mb-1.5 text-[11px] font-semibold text-ink/55">{label}</div>
                <div className="flex items-center gap-1">
                  <input type="number" min={1} aria-label={label} className={`${PRICE_INPUT} min-w-0 flex-1 rounded-lg bg-white px-2 py-1.5 text-sm outline-none focus:ring-2 focus:ring-brand-100`} placeholder={t('السعر', 'Price')} value={quick[k]} onChange={(e) => setQuick({ ...quick, [k]: e.target.value })} />
                  <button className="shrink-0 rounded-lg px-2 py-1.5 text-xs font-semibold text-brand-700 hover:bg-white disabled:opacity-40" disabled={!(+quick[k] > 0)} onClick={() => fill(idx, quick[k])}>{t('تعبئة', 'Fill')}</button>
                </div>
              </div>
            ))}
          </div>
          <div className="mt-3 divide-y divide-black/5 overflow-hidden rounded-2xl border border-black/[0.07]">
            {WEEKDAYS.map((w, i) => {
              const set = v[i] !== ''
              const b = breakdown(set ? +v[i] || 0 : d.basePrice, fees)
              return (
                <label key={i} className={`flex items-center gap-3 px-3 py-2 transition focus-within:bg-brand-50/70 ${i >= WEEKEND_START ? 'bg-gold/[0.06]' : ''}`}>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5 text-sm font-semibold">{t(...w)}{i >= WEEKEND_START && <span className="rounded-full bg-gold/20 px-1.5 text-[10px] font-medium text-amber-700">{t('نهاية الأسبوع', 'Weekend')}</span>}</span>
                    <span className="mt-0.5 block truncate text-[11px] text-ink/50">{set ? <>{t('صافيك', 'Net')} <b className="text-mint">{money(b.net)}</b></> : t('السعر الأساسي', 'Base price')}</span>
                  </span>
                  <span className="relative w-28 shrink-0">
                    <input type="number" min={1} className={`${PRICE_INPUT} w-full rounded-xl border bg-white py-1.5 pe-9 ps-2.5 text-sm font-bold tabular-nums outline-none focus:border-brand-400 ${set ? 'border-brand-200' : 'border-black/10'}`} placeholder={String(Math.round(d.basePrice))} value={v[i]}
                      onChange={(e) => fill([i], e.target.value)} />
                    <span className="pointer-events-none absolute end-2.5 top-1/2 -translate-y-1/2 text-[11px] text-ink/40">{t('ر.س', 'SAR')}</span>
                  </span>
                </label>
              )
            })}
          </div>
          <div className="sticky -bottom-4 -mx-4 -mb-4 mt-3 flex items-center gap-2 border-t border-black/5 bg-white px-4 py-3">
            <button className="btn-primary btn-sm flex-1 justify-center" disabled={!vals || busy} onClick={save}>{busy && <Spinner className="size-4" />}{t('احفظ الأسعار', 'Save prices')}</button>
            {vals && <button className="btn-ghost btn-sm" onClick={() => setVals(null)}>{t('تراجع', 'Undo')}</button>}
          </div>
        </div>
      )}
    </Loadable>
  )
}

const ALL_DAYS = WEEKDAYS.map((_, i) => i)
const MAX_DAY_DISCOUNT = 90
const emptySeason = (patch = {}) => ({ ids: [], name: '', from: '', to: '', price: '', weekdays: [], discounts: {}, ...patch })
const discounted = (price, percent) => r2((price * (100 - (+percent || 0))) / 100)

/** A season with a discount per weekday is stored as one row per distinct price; this joins those rows back into one season. */
function groupSeasons(rows) {
  const groups = []
  rows.forEach((s) => {
    const group = groups.find((g) => g.name === s.name && g.from === s.from && g.to === s.to && s.weekdays.length > 0 && g.rows.every((x) => x.weekdays.length > 0 && !x.weekdays.some((d) => s.weekdays.includes(d))))
    if (group) group.rows.push(s); else groups.push({ name: s.name, from: s.from, to: s.to, rows: [s] })
  })
  return groups.map((g) => {
    const price = Math.max(...g.rows.map((x) => x.price))
    const days = g.rows.flatMap((x) => (x.weekdays.length ? x.weekdays : ALL_DAYS).map((day) => ({ day, price: x.price, percent: r2(((price - x.price) / price) * 100) }))).sort((a, b) => a.day - b.day)
    return { ...g, ids: g.rows.map((x) => x.id), price, days, varied: g.rows.length > 1 }
  })
}

/** Turns the form into the rows to store: days sharing the same final price share a row. */
function seasonRows(edit) {
  const days = edit.weekdays.length ? [...edit.weekdays].sort((a, b) => a - b) : ALL_DAYS
  const byPrice = new Map()
  days.forEach((d) => { const price = discounted(+edit.price, edit.discounts[d]); byPrice.set(price, [...(byPrice.get(price) || []), d]) })
  const everyDay = !edit.weekdays.length && byPrice.size === 1
  return [...byPrice].map(([price, weekdays]) => ({ name: edit.name, from: edit.from, to: edit.to, price, weekdays: everyDay ? [] : weekdays }))
}

function DayDiscounts({ edit, setEdit }) {
  const { t, num } = useLang()
  const active = edit.weekdays.length ? edit.weekdays : ALL_DAYS
  const toggle = (d) => setEdit({ ...edit, weekdays: edit.weekdays.includes(d) ? edit.weekdays.filter((x) => x !== d) : [...edit.weekdays, d] })
  const setPercent = (d, value) => {
    const clean = value.replace(/[^\d.]/g, '')
    setEdit({ ...edit, discounts: { ...edit.discounts, [d]: +clean > MAX_DAY_DISCOUNT ? String(MAX_DAY_DISCOUNT) : clean } })
  }
  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <div className="label !mb-0">{t('خصم كل يوم % (اختياري)', 'Discount per day % (optional)')}</div>
        <button type="button" className="shrink-0 text-xs font-medium text-brand-700" onClick={() => setEdit({ ...edit, weekdays: [4, 5, 6] })}>{t('نهاية الأسبوع', 'Weekend')}</button>
      </div>
      <p className="mb-2 mt-1 text-[11px] leading-5 text-ink/50">{t('حدد نسبة مختلفة لكل يوم. وإذا اخترت أيامًا معيّنة، فسيُطبَّق الموسم عليها فقط.', 'Set a different percent for each day. If you pick days, the season applies to them only.')}</p>
      <div className="grid grid-cols-7 gap-1">
        {WEEKDAYS.map((w, i) => {
          const on = active.includes(i)
          const percent = +edit.discounts[i] || 0
          return (
            <div key={w[1]} className="min-w-0 text-center">
              <button type="button" aria-pressed={edit.weekdays.includes(i)} onClick={() => toggle(i)} className={`w-full truncate rounded-lg border py-1.5 text-[11px] font-semibold transition ${edit.weekdays.includes(i) ? 'border-brand-400 bg-brand-50 text-brand-700' : on ? 'border-black/10 hover:border-brand-300' : 'border-black/5 text-ink/35'}`}>{t(...w)}</button>
              <input inputMode="decimal" disabled={!on} placeholder="0" aria-label={t(`نسبة خصم يوم ${w[0]}`, `${w[1]} discount percent`)} className="mt-1 w-full rounded-lg border border-black/10 py-1.5 text-center text-xs font-bold tabular-nums outline-none focus:border-brand-400 disabled:bg-sand disabled:text-ink/25" value={on ? edit.discounts[i] || '' : ''} onChange={(e) => setPercent(i, e.target.value)} />
              <div className={`mt-1 truncate text-[10px] tabular-nums ${percent > 0 && on ? 'font-bold text-coral' : 'text-ink/45'}`}>{on && +edit.price > 0 ? num(Math.round(discounted(+edit.price, percent))) : '—'}</div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function Seasons({ propertyId, seed, fees, onChanged }) {
  const { t, money, date, num } = useLang()
  const toast = useToast()
  const st = useFetch(`/api/host/properties/${propertyId}/seasons`, [propertyId])
  const [edit, setEdit] = useState(null)
  const [del, setDel] = useState(null)
  const [busy, setBusy] = useState(false)
  const url = `/api/host/properties/${propertyId}/seasons`
  const open = (s) => setEdit(s ? emptySeason({
    ids: s.ids, name: s.name, from: s.from, to: s.to, price: String(s.price),
    weekdays: s.days.length === ALL_DAYS.length ? [] : s.days.map((d) => d.day),
    discounts: Object.fromEntries(s.days.filter((d) => d.percent > 0).map((d) => [d.day, String(d.percent)])),
  }) : emptySeason())
  // "حفظ كموسم" from the calendar selection opens the form with those dates.
  useEffect(() => { if (seed) setEdit(emptySeason({ from: seed.from, to: seed.to, price: seed.price || '' })) }, [seed])
  const save = async () => {
    setBusy(true)
    try {
      const rows = seasonRows(edit)
      for (const [i, row] of rows.entries()) {
        if (edit.ids[i]) await api.put(`${url}/${edit.ids[i]}`, row); else await api.post(url, row)
      }
      await Promise.all(edit.ids.slice(rows.length).map((id) => api.del(`${url}/${id}`)))
      toast(t('تم حفظ الموسم', 'Season saved')); setEdit(null); onChanged()
    } catch (e) { toast(errorText(e, t), 'error') } finally { setBusy(false); st.reload() }
  }
  return (
    <div>
      <p className="text-xs leading-5 text-ink/55">{t('فترات لها سعر خاص (رمضان، الإجازات، موسم الرياض…). سعر الليلة المحدد في التقويم يُطبَّق بدلًا من سعر الموسم.', 'Periods with their own price (holidays, events…). A single night\'s custom price wins over the season.')}</p>
      <button className="btn-soft btn-sm mb-3 mt-3 w-full justify-center" onClick={() => open(null)}><Plus className="size-4" />{t('موسم جديد', 'New season')}</button>
      <Loadable state={st} empty={<EmptyRow text={t('لم تُنشئ مواسم حتى الآن', 'No seasons')} />}>
        {(list) => (
          <div className="space-y-2.5">
            {groupSeasons(list).map((s) => (
              <div key={s.ids[0]} className="rounded-2xl border border-violet-100 bg-violet-50/50 p-3.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2 text-sm font-semibold"><span className="size-2.5 shrink-0 rounded-full bg-violet-500" /><span className="truncate">{s.name}</span></div>
                  <b className="shrink-0 tabular-nums text-violet-700">{money(s.price)}</b>
                </div>
                {s.varied && (
                  <ul className="mt-2 flex flex-wrap gap-1">
                    {s.days.map((d) => <li key={d.day} className="rounded-lg bg-white px-2 py-1 text-[11px] shadow-sm">{t(...WEEKDAYS[d.day])} <b className="tabular-nums">{num(Math.round(d.price))}</b>{d.percent > 0 && <span className="ms-1 font-bold text-coral">-{num(Math.round(d.percent))}%</span>}</li>)}
                  </ul>
                )}
                <div className="mt-1.5 flex items-center justify-between gap-2">
                  <div className="min-w-0 text-xs leading-5 text-ink/50">{date(s.from, { day: 'numeric', month: 'short' })} ← {date(s.to, { day: 'numeric', month: 'short', year: 'numeric' })}
                    {!s.varied && s.days.length < ALL_DAYS.length && ` · ${s.days.map((d) => t(...WEEKDAYS[d.day])).join('، ')}`}</div>
                  <div className="flex shrink-0 items-center">
                    <button className="grid size-8 place-items-center rounded-lg text-ink/60 hover:bg-white" aria-label={t('تعديل الموسم', 'Edit season')} onClick={() => open(s)}><Pencil className="size-4" /></button>
                    <button className="grid size-8 place-items-center rounded-lg text-coral hover:bg-white" aria-label={t('احذف الموسم', 'Delete season')} onClick={() => setDel(s)}><Trash2 className="size-4" /></button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </Loadable>
      <AbovePage>
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.ids.length ? t('تعديل الموسم', 'Edit season') : t('موسم جديد', 'New season')}>
        {edit && (
          <div className="space-y-3">
            <input className="input" placeholder={t('اسم الموسم (مثلًا: إجازة منتصف العام)', 'Season name')} value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
            <div className="grid grid-cols-2 gap-3">
              <label className="text-sm">{t('من', 'From')}<input type="date" className="input" value={edit.from} onChange={(e) => setEdit({ ...edit, from: e.target.value })} /></label>
              <label className="text-sm">{t('إلى', 'To')}<input type="date" className="input" value={edit.to} min={edit.from} onChange={(e) => setEdit({ ...edit, to: e.target.value })} /></label>
            </div>
            <div><label className="label">{t('سعر الليلة في الموسم (ر.س)', 'Nightly price in the season (SAR)')}</label><input type="number" min={1} className="input" value={edit.price} onChange={(e) => setEdit({ ...edit, price: e.target.value })} /></div>
            {+edit.price > 0 && <div className="rounded-2xl bg-sand p-3"><Breakdown price={+edit.price} fees={fees} /></div>}
            <DayDiscounts edit={edit} setEdit={setEdit} />
            {edit.from && edit.to && <p className="text-xs text-ink/50">{t(`${num(Math.round((parse(edit.to) - parse(edit.from)) / 86400000) + 1)} يوم`, `${num(Math.round((parse(edit.to) - parse(edit.from)) / 86400000) + 1)} days`)}</p>}
            <button className="btn-primary w-full" disabled={busy || !edit.name.trim() || !edit.from || !edit.to || !(+edit.price > 0)} onClick={save}>{busy && <Spinner className="size-4" />}{t('احفظ الموسم', 'Save season')}</button>
          </div>
        )}
      </Modal>
      <Confirm open={!!del} onClose={() => setDel(null)} danger title={t('هل تريد حذف الموسم؟', 'Delete season?')} text={del?.name}
        onConfirm={async () => { await Promise.all(del.ids.map((id) => api.del(`${url}/${id}`))); st.reload(); onChanged() }} />
      </AbovePage>
    </div>
  )
}

const timeLabel = (s, ar) => { const [h, m] = s.split(':').map(Number); const pm = h >= 12; const hh = h % 12 || 12; return `${hh}:${String(m).padStart(2, '0')} ${ar ? (pm ? 'م' : 'ص') : pm ? 'PM' : 'AM'}` }

const MAX_STACKED_DISCOUNT = 90

/** Combined discount at each moment it changes today (Saudi time), matching PricingService.AutoDiscount on the server. */
const stackSteps = (rules) => {
  const weekday = new Date(Date.now() + 3 * 3600 * 1000).getUTCDay()
  const live = rules.filter((r) => r.isActive && (!r.weekdays.length || r.weekdays.includes(weekday)))
  const times = [...new Set(live.flatMap((r) => [r.startTime, r.endTime]).filter(Boolean))].sort()
  return times.map((time) => ({
    time,
    percent: Math.min(MAX_STACKED_DISCOUNT, live.filter((r) => r.startTime <= time && (!r.endTime || time < r.endTime)).reduce((sum, r) => sum + r.percent, 0)),
  }))
}

function Discounts({ propertyId, onChanged }) {
  const { t, ar, num } = useLang()
  const toast = useToast()
  const st = useFetch(`/api/host/properties/${propertyId}/discounts`, [propertyId])
  const [edit, setEdit] = useState(null)
  const [busy, setBusy] = useState(false)
  const describe = (r) => {
    const nights = r.daysAhead === 0 ? t('ليلة نفس اليوم', 'that night') : t(`الليالي من اليوم حتى ${num(r.daysAhead)} أيام بعده`, `nights from that day to ${r.daysAhead} days ahead`)
    const when = r.endTime ? t(`من ${timeLabel(r.startTime, ar)} حتى ${timeLabel(r.endTime, ar)}`, `from ${timeLabel(r.startTime, ar)} to ${timeLabel(r.endTime, ar)}`) : t(`من ${timeLabel(r.startTime, ar)} حتى منتصف الليل`, `from ${timeLabel(r.startTime, ar)} until midnight`)
    const days = r.weekdays.length ? r.weekdays.map((d) => t(...WEEKDAYS[d])).join('، ') : t('كل يوم', 'Every day')
    return `${days} ${when}: ${t('خصم', 'discount')} ${num(r.percent)}% ${t('على', 'on')} ${nights}`
  }
  const save = async (rule, patch = {}) => {
    setBusy(true)
    try {
      const body = { ...rule, ...patch, percent: +rule.percent, daysAhead: +rule.daysAhead, endTime: (patch.endTime ?? rule.endTime) || null }
      if (rule.id) await api.put(`/api/host/properties/${propertyId}/discounts/${rule.id}`, body); else await api.post(`/api/host/properties/${propertyId}/discounts`, body)
      toast(t('تم الحفظ — سيعمل الخصم تلقائيًا كل يوم', 'Saved — the discount now runs automatically every day')); setEdit(null); st.reload(); onChanged()
    } catch (e) { toast(errorText(e, t), 'error') } finally { setBusy(false) }
  }
  return (
    <div>
      <div className="mb-3">
        <p className="text-xs leading-5 text-ink/55">{t(`يبدأ كل خصم في وقته ويُضاف إلى الخصومات السابقة له (بتوقيت السعودية). مع نهاية اليوم يعود الخصم إلى صفر، ويتكرر الترتيب نفسه تلقائيًا في اليوم التالي. أعلى خصم مجمّع ${num(MAX_STACKED_DISCOUNT)}%.`, `Each discount starts at its time and adds to the ones before it (Saudi time). At the end of the day the total returns to zero, then repeats tomorrow. The combined maximum is ${MAX_STACKED_DISCOUNT}%.`)}</p>
        <button className="btn-soft btn-sm mt-3 w-full justify-center" onClick={() => setEdit({ name: t('خصم اللحظة الأخيرة', 'Last-minute deal'), percent: '20', startTime: '18:00', endTime: '', daysAhead: 0, weekdays: [], isActive: true })}><Plus className="size-4" />{t('خصم جديد', 'New discount')}</button>
      </div>
      <Loadable state={st} empty={<EmptyRow text={t('لم تُنشئ خصمًا تلقائيًا حتى الآن', 'No automatic discounts')} />}>
        {(list) => (
          <div className="space-y-3">
            {stackSteps(list).length > 0 && (
              <div className="rounded-2xl border border-black/5 bg-sand p-4">
                <div className="mb-2 text-xs font-semibold text-ink/55">{t('خصم ليلة اليوم خلال اليوم', "Tonight's discount through the day")}</div>
                <div className="flex flex-wrap gap-2">
                  {stackSteps(list).map((s) => (
                    <div key={s.time} className="rounded-xl bg-white px-3 py-1.5 text-center shadow-sm">
                      <div className="text-[11px] text-ink/50">{timeLabel(s.time, ar)}</div>
                      <div className="text-sm font-bold text-coral">{num(s.percent)}%</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          <div className="space-y-2.5">
            {list.map((r) => (
              <div key={r.id} className={`rounded-2xl border p-3.5 ${r.isActive ? 'border-coral/20 bg-coral/5' : 'border-black/5 bg-sand'}`}>
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2 text-sm font-semibold"><span className="truncate">{r.name}</span> <Pill tone={r.isActive ? 'green' : 'gray'}>{r.isActive ? t('مفعّل', 'On') : t('متوقف', 'Off')}</Pill></div>
                  <button className={`relative h-6 w-11 shrink-0 rounded-full transition ${r.isActive ? 'bg-mint' : 'bg-black/15'}`} disabled={busy} onClick={() => save(r, { isActive: !r.isActive })} aria-label={t('تشغيل أو إيقاف الخصم', 'Turn discount on or off')}>
                    <span className={`absolute top-0.5 size-5 rounded-full bg-white shadow transition-all ${r.isActive ? 'start-[22px]' : 'start-0.5'}`} />
                  </button>
                </div>
                <div className="mt-1.5 flex items-end justify-between gap-2">
                  <div className="min-w-0 text-xs leading-5 text-ink/55">{describe(r)}</div>
                  <div className="flex shrink-0 items-center">
                    <button className="grid size-8 place-items-center rounded-lg text-ink/60 hover:bg-white" aria-label={t('تعديل الخصم', 'Edit discount')} onClick={() => setEdit({ ...r, percent: String(r.percent), endTime: r.endTime || '' })}><Pencil className="size-4" /></button>
                    <button className="grid size-8 place-items-center rounded-lg text-coral hover:bg-white" aria-label={t('احذف الخصم', 'Delete discount')} onClick={async () => { await api.del(`/api/host/properties/${propertyId}/discounts/${r.id}`); st.reload(); onChanged() }}><Trash2 className="size-4" /></button>
                  </div>
                </div>
              </div>
            ))}
          </div>
          </div>
        )}
      </Loadable>
      <AbovePage>
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? t('تعديل الخصم', 'Edit discount') : t('خصم تلقائي جديد', 'New automatic discount')}>
        {edit && (
          <div className="space-y-3">
            <input className="input" placeholder={t('اسم الخصم', 'Name')} value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
            <div className="grid grid-cols-3 gap-3">
              <label className="text-sm">{t('نسبة الخصم %', 'Percent %')}<input type="number" min={1} max={90} className="input" value={edit.percent} onChange={(e) => setEdit({ ...edit, percent: e.target.value })} /></label>
              <label className="text-sm">{t('وقت البدء', 'Starts at')}<input type="time" className="input" value={edit.startTime} onChange={(e) => setEdit({ ...edit, startTime: e.target.value })} /></label>
              <label className="text-sm">{t('وقت الانتهاء (اختياري)', 'Ends (optional)')}<input type="time" className="input" value={edit.endTime} onChange={(e) => setEdit({ ...edit, endTime: e.target.value })} /></label>
            </div>
            <div><label className="label">{t('يُطبَّق على', 'Applies to')}</label>
              <Select className="input" value={String(edit.daysAhead)} onChange={(e) => setEdit({ ...edit, daysAhead: +e.target.value })}>
                <option value="0">{t('ليلة اليوم نفسه فقط (اللحظة الأخيرة)', 'Same-day night only (last minute)')}</option>
                <option value="1">{t('الليلة وغدًا', 'Tonight and tomorrow')}</option>
                <option value="2">{t('حتى يومين بعد اليوم', 'Up to 2 days ahead')}</option>
                <option value="3">{t('حتى 3 أيام بعد اليوم', 'Up to 3 days ahead')}</option>
                <option value="7">{t('حتى أسبوع بعد اليوم', 'Up to a week ahead')}</option>
              </Select></div>
            <div><div className="label">{t('الأيام (تركها فارغة = كل يوم)', 'Days (empty = every day)')}</div><WeekdayPicker value={edit.weekdays} onChange={(v) => setEdit({ ...edit, weekdays: v })} /></div>
            {+edit.percent > 0 && edit.startTime && <div className="rounded-2xl bg-coral/10 p-3 text-sm text-coral">{describe({ ...edit, percent: +edit.percent, endTime: edit.endTime || null })}</div>}
            <button className="btn-primary w-full" disabled={busy || !(+edit.percent > 0) || !edit.startTime} onClick={() => save(edit)}>{busy && <Spinner className="size-4" />}{t('حفظ وتفعيل', 'Save & enable')}</button>
          </div>
        )}
      </Modal>
      </AbovePage>
    </div>
  )
}

export function HostCalendar() {
  const { t, date, num, ar, money } = useLang()
  const toast = useToast()
  const props = useFetch('/api/host/properties')
  const [params, setParams] = useSearchParams()
  const propertyId = params.get('property') || props.data?.[0]?.id
  const [month, setMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1) })
  const [sel, setSel] = useState({ from: null, to: null })
  const [price, setPrice] = useState('')
  const [days, setDays] = useState([])
  const [more, setMore] = useState(false)
  const [busy, setBusy] = useState(null)
  const [version, setVersion] = useState(0)
  const [tab, setTab] = useState('weekly')
  const [seasonSeed, setSeasonSeed] = useState(null)
  const first = new Date(month.getFullYear(), month.getMonth(), 1)
  const last = new Date(month.getFullYear(), month.getMonth() + 1, 0)
  const gridStart = addDays(iso(first), -first.getDay())
  const gridEnd = addDays(iso(last), 6 - last.getDay())
  const cal = useFetch(propertyId ? `/api/host/properties/${propertyId}/calendar?from=${gridStart}&to=${gridEnd}` : null, [propertyId, gridStart, version])
  const [lo, hi] = sel.from && sel.to ? [sel.from, sel.to].sort() : [sel.from, sel.from]
  const count = lo ? Math.round((parse(hi) - parse(lo)) / 86400000) + 1 : 0
  const selectedDay = lo && lo === hi ? cal.data?.days.find((d) => d.date === lo) : null
  const monthLabel = useMemo(() => month.toLocaleDateString(ar ? 'ar-SA-u-ca-gregory-nu-latn' : 'en', { month: 'long', year: 'numeric' }), [month, ar])
  const refresh = () => setVersion((v) => v + 1)
  const clear = () => { setSel({ from: null, to: null }); setPrice(''); setDays([]); setMore(false) }
  const thisMonth = new Date(); thisMonth.setDate(1); thisMonth.setHours(0, 0, 0, 0)

  const pick = (d) => setSel((s) => (!s.from || s.to ? { from: d, to: null } : { from: s.from, to: d }))
  const apply = async (patch, label) => {
    setBusy(label)
    try {
      const r = await api.put(`/api/host/properties/${propertyId}/calendar`, { from: lo, to: hi, weekdays: days.length ? days : null, resetPrice: false, ...patch })
      toast(r.skipped ? t(`تم التحديث. لم يتم إغلاق ${r.skipped} ليلة محجوزة`, `Updated. ${r.skipped} booked nights were not closed`) : t('تم تحديث التقويم', 'Calendar updated'))
      refresh(); if (label === 'price') setPrice('')
    } catch (e) { toast(errorText(e, t), 'error') } finally { setBusy(null) }
  }

  return (
    <div className={lo ? 'pb-40' : ''}>
      <Loadable state={props} empty={<EmptyRow text={t('أضف وحدة أولًا لتظهر في التقويم', 'Add a unit first')} />}>
        {(list) => (
          <div className="space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h1 className="text-2xl font-bold md:text-3xl">{t('التقويم والأسعار', 'Calendar & pricing')}</h1>
                <p className="mt-1 text-ink/55">{t('حدد أسعارك، وأنشئ المواسم والخصومات، وأغلق الأيام غير المتاحة', 'Set prices, seasons and discounts, and close the days you are away')}</p>
              </div>
              <div className="w-full sm:w-80">
                <Select className="input !py-2.5 shadow-soft" value={propertyId} onChange={(e) => { setParams({ property: e.target.value }); clear() }}>
                  {list.map((p) => (
                    <option key={p.id} value={p.id} label={p.title}>
                      <span className="flex min-w-0 items-center gap-2.5"><Img src={p.images[0]} className="size-8 shrink-0 rounded-lg" /><span className="truncate">{p.title}</span></span>
                    </option>
                  ))}
                </Select>
              </div>
            </div>

            <div className="@container">
            <div className="grid items-start gap-5 @[50rem]:grid-cols-[minmax(0,1fr)_21rem] @[72rem]:grid-cols-[minmax(0,1fr)_24rem]">
            <div className="card min-w-0 p-4 sm:p-5">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <button className="grid size-9 place-items-center rounded-full border border-black/5 hover:bg-brand-50" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}>{ar ? <ChevronRight className="size-4" /> : <ChevronLeft className="size-4" />}</button>
                  <h2 className="min-w-36 text-center text-lg font-bold">{monthLabel}</h2>
                  <button className="grid size-9 place-items-center rounded-full border border-black/5 hover:bg-brand-50" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}>{ar ? <ChevronLeft className="size-4" /> : <ChevronRight className="size-4" />}</button>
                  {month.getTime() !== thisMonth.getTime() && <button className="ms-1 rounded-full bg-brand-50 px-3 py-1.5 text-xs font-semibold text-brand-700" onClick={() => setMonth(thisMonth)}>{t('هذا الشهر', 'Today')}</button>}
                </div>
              </div>
              <Loadable state={cal}>{(d) => <MonthGrid data={d} month={month} range={[lo, hi]} onPick={pick} />}</Loadable>
              <div className="mt-4"><Legend /></div>
              <p className="mt-3 text-xs leading-5 text-ink/45">{t('اضغط على يوم أو اختر فترة (يوم البداية ثم يوم النهاية) لتغيير سعرها أو إغلاقها. ومرّر المؤشر على أي يوم لمعرفة ما يدفعه الضيف وصافي ربحك.', 'Click a day or a range (start, then end) to change its price or close it. Hover a day to see what the guest pays and your net.')}</p>
            </div>

            {propertyId && cal.data && (
              <aside aria-label={t('الأسعار والمواسم', 'Pricing and seasons')} className="card flex min-w-0 flex-col overflow-hidden @[50rem]:sticky @[50rem]:top-24 @[50rem]:max-h-[calc(100dvh-7.5rem)]">
                <div className="shrink-0 border-b border-black/5 p-4">
                  <h2 className="font-bold">{t('الأسعار والمواسم', 'Pricing & seasons')}</h2>
                  <div role="tablist" aria-label={t('إعدادات الأسعار', 'Pricing settings')} className="mt-3 grid grid-cols-3 gap-1 rounded-xl bg-sand p-1">
                    {[['weekly', Tag, t('الأسبوع', 'Weekly')], ['seasons', CalendarRange, t('المواسم', 'Seasons')], ['discounts', Zap, t('الخصومات', 'Discounts')]].map(([k, TabIcon, label]) => (
                      <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`flex min-w-0 items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-semibold transition ${tab === k ? 'bg-white text-brand-700 shadow-sm' : 'text-ink/55 hover:text-brand-700'}`}><TabIcon className="size-3.5 shrink-0" /><span className="truncate">{label}</span></button>
                    ))}
                  </div>
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto p-4">
                  {tab === 'weekly' && <WeeklyPrices key={propertyId} propertyId={propertyId} fees={cal.data.fees} onChanged={refresh} />}
                  {tab === 'seasons' && <Seasons key={propertyId} propertyId={propertyId} seed={seasonSeed} fees={cal.data.fees} onChanged={refresh} />}
                  {tab === 'discounts' && <Discounts key={propertyId} propertyId={propertyId} onChanged={refresh} />}
                </div>
                <p className="flex shrink-0 items-start gap-1.5 border-t border-black/5 bg-sand/50 px-4 py-2.5 text-[11px] leading-5 text-ink/50"><Clock className="mt-0.5 size-3.5 shrink-0" />{t('الأولوية: سعر الليلة ← الموسم ← يوم الأسبوع ← السعر الأساسي، وبعدها الخصم التلقائي.', 'Priority: custom night → season → weekday → base price, then any automatic discount.')}</p>
              </aside>
            )}
            </div>
            </div>
          </div>
        )}
      </Loadable>

      {/* Floating editor for the selected days (no layout jump). */}
      {lo && cal.data && (
        <div className="pointer-events-none fixed inset-x-0 bottom-4 z-40 flex justify-center px-3 lg:ps-64">
          <div className="pointer-events-auto w-full max-w-3xl rounded-3xl border border-brand-100 bg-white/95 p-3 shadow-[0_24px_60px_-18px_rgba(29,60,78,0.45)] backdrop-blur">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-2 rounded-2xl bg-brand-50 px-3 py-2">
                <button className="grid size-6 place-items-center rounded-full text-brand-700 hover:bg-white" onClick={clear} aria-label="clear"><X className="size-4" /></button>
                <div className="leading-tight">
                  <div className="text-sm font-bold text-brand-800">{date(lo, { day: 'numeric', month: 'short' })}{hi !== lo && ` – ${date(hi, { day: 'numeric', month: 'short' })}`}</div>
                  <div className="text-[11px] text-brand-700/70">{count === 1 ? (selectedDay ? `${t('الآن', 'Now')} ${money(selectedDay.price)}` : '') : t(`${num(count)} يوم`, `${num(count)} days`)}</div>
                </div>
              </div>
              <div className="relative min-w-40 flex-1">
                <input type="number" min={1} className="input !py-2.5 pe-12 text-base font-bold" placeholder={t('السعر الجديد لليلة', 'New nightly price')} value={price}
                  onChange={(e) => setPrice(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && +price > 0 && apply({ price: +price }, 'price')} />
                <span className="pointer-events-none absolute end-4 top-1/2 -translate-y-1/2 text-xs text-ink/40">{t('ر.س', 'SAR')}</span>
              </div>
              <button className="btn-primary" disabled={!(+price > 0) || !!busy} onClick={() => apply({ price: +price }, 'price')}>{busy === 'price' ? <Spinner className="size-4" /> : <Check className="size-4" />}{t('تطبيق', 'Apply')}</button>
              <div className="flex items-center gap-1 border-s border-black/5 ps-2">
                <IconBtn title={t('استعادة السعر الأصلي', 'Reset price')} busy={busy === 'reset'} onClick={() => apply({ resetPrice: true }, 'reset')}><RotateCcw className="size-4" /></IconBtn>
                <IconBtn title={t('إغلاق الأيام', 'Close days')} busy={busy === 'block'} onClick={() => apply({ blocked: true }, 'block')}><Lock className="size-4" /></IconBtn>
                <IconBtn title={t('فتح الأيام', 'Open days')} busy={busy === 'open'} onClick={() => apply({ blocked: false }, 'open')}><Unlock className="size-4" /></IconBtn>
                <IconBtn title={t('خيارات', 'More')} active={more} onClick={() => setMore(!more)}><SlidersHorizontal className="size-4" /></IconBtn>
              </div>
            </div>
            {(more || +price > 0) && (
              <div className="mt-3 grid gap-3 border-t border-black/5 pt-3 md:grid-cols-2">
                {+price > 0 ? <div className="rounded-2xl bg-sand p-3"><Breakdown price={+price} fees={cal.data.fees} compact /></div>
                  : selectedDay && !selectedDay.booking ? <div className="rounded-2xl bg-sand p-3"><Breakdown price={selectedDay.price} fees={cal.data.fees} compact /></div> : <div />}
                <div className="space-y-2">
                  {count > 1 && <div><div className="mb-1 text-xs font-semibold text-ink/50">{t('تطبيق على أيام معيّنة فقط', 'Only on these weekdays')}</div><WeekdayPicker value={days} onChange={setDays} /></div>}
                  {count > 1 && <button className="btn-ghost btn-sm w-full" onClick={() => { setSeasonSeed({ from: lo, to: hi, price, at: Date.now() }); setTab('seasons'); clear() }}><CalendarRange className="size-4" />{t('حفظ الفترة كموسم', 'Save range as a season')}</button>}
                  <p className="text-[11px] leading-5 text-ink/45">{t('لا يمكن إغلاق ليلة محجوزة، وعند الضرورة ألغِ الحجز من صفحة الحجوزات.', 'Booked nights cannot be closed; cancel the booking instead.')}</p>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function IconBtn({ title, onClick, busy, active, children }) {
  return (
    <button title={title} aria-label={title} onClick={onClick} disabled={busy}
      className={`grid size-10 place-items-center rounded-xl transition ${active ? 'bg-brand-600 text-white' : 'text-ink/60 hover:bg-brand-50 hover:text-brand-700'}`}>
      {busy ? <Spinner className="size-4" /> : children}
    </button>
  )
}
