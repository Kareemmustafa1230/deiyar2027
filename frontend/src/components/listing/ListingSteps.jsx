import { Link } from 'react-router-dom'
import { Check, Gem, MapPin, Maximize, Sparkles, Trees, UsersRound } from 'lucide-react'
import { Icon } from '../ui'
import { FileUpload } from '../kit'
import { useLang } from '../../lib/i18n'

export const TITLE_LIMIT = 50
export const DESCRIPTION_LIMIT = 500
export const HIGHLIGHT_COUNT = 2

const AMENITY_GROUPS = [['Amenity', 'المزايا', 'Amenities'], ['Kitchen', 'المطبخ', 'Kitchen'], ['PoolType', 'المسابح', 'Pools'], ['BathType', 'الحمامات', 'Bathrooms']]

export const HIGHLIGHTS = [
  ['quiet', Trees, 'هادئ', 'Peaceful', 'الهادئ', 'peaceful'], ['unique', Gem, 'مميز', 'Unique', 'المميز', 'unique'], ['family', UsersRound, 'مناسب للعائلة', 'Family friendly', 'المناسب للعائلة', 'family-friendly'],
  ['stylish', Sparkles, 'أنيق', 'Stylish', 'الأنيق', 'stylish'], ['central', MapPin, 'مركزي', 'Central', 'المركزي', 'central'], ['spacious', Maximize, 'واسع', 'Spacious', 'الواسع', 'spacious'],
]

export function highlightSentence(keys, t) {
  const [a, b] = keys.map((key) => HIGHLIGHTS.find((h) => h[0] === key))
  return a && b ? t(`استرخِ في هذا المكان ${a[4]} و${b[4]}.`, `Relax in this ${a[5]} and ${b[5]} place.`) : ''
}

function Title({ title, subtitle }) {
  return <div className="mb-7"><h1 className="text-2xl font-bold leading-tight md:text-4xl">{title}</h1>{subtitle && <p className="mt-3 leading-7 text-ink/60 md:text-lg">{subtitle}</p>}</div>
}

export function AmenitiesStep({ lookups, selected, onChange }) {
  const { t, n } = useLang()
  const toggle = (id) => onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id])
  return (
    <div className="mx-auto max-w-3xl px-6 py-6">
      <Title title={t('أخبر الضيوف بالميزات التي سيجدونها في مكانك', 'Tell guests what your place offers')} subtitle={t('يمكنك إضافة المزيد من الميزات بعد نشر إعلانك.', 'You can add more amenities after you publish.')} />
      {AMENITY_GROUPS.filter(([kind]) => lookups[kind]?.length).map(([kind, ar, en]) => (
        <section key={kind} className="mb-8">
          <h2 className="mb-4 text-lg font-semibold">{t(ar, en)}</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
            {lookups[kind].map((item) => {
              const on = selected.includes(item.id)
              return <button key={item.id} type="button" aria-pressed={on} onClick={() => toggle(item.id)} className={`min-h-28 rounded-xl border p-4 text-start transition ${on ? 'border-ink bg-black/[.04] ring-1 ring-ink' : 'border-black/15 hover:border-ink'}`}><Icon name={item.icon} className="size-8 stroke-[1.5]" /><span className="mt-3 block font-medium">{n(item)}</span></button>
            })}
          </div>
        </section>
      ))}
    </div>
  )
}

function TextStep({ title, subtitle, value, limit, rows, onChange, label }) {
  const { num } = useLang()
  return (
    <div className="mx-auto grid min-h-full max-w-2xl content-center px-6 py-6">
      <Title title={title} subtitle={subtitle} />
      <textarea rows={rows} maxLength={limit} aria-label={label} className="w-full resize-y rounded-xl border border-black/40 p-5 text-lg leading-8 outline-none focus:border-ink" value={value} onChange={(e) => onChange(e.target.value)} />
      <div className="mt-2 text-sm font-semibold text-ink/60" dir="ltr" style={{ textAlign: 'start' }}>{num(value.length)}/{num(limit)}</div>
    </div>
  )
}

export function TitleStep({ value, onChange }) {
  const { t } = useLang()
  return <TextStep label={t('اسم الإعلان', 'Listing title')} title={t('الآن، لنختر اسمًا لمكانك', 'Now, give your place a title')} subtitle={t('الأسماء القصيرة أكثر فعالية. لا تقلق، يمكنك دائمًا تغيير الاسم لاحقًا.', 'Short titles work best. You can always change it later.')} value={value} limit={TITLE_LIMIT} rows={4} onChange={onChange} />
}

export function DescriptionStep({ value, onChange }) {
  const { t } = useLang()
  return <TextStep label={t('وصف المكان', 'Listing description')} title={t('اكتب وصفًا للمكان', 'Write a description')} subtitle={t('أخبرنا ما الذي يميز مكانك عن غيره.', 'Share what makes your place special.')} value={value} limit={DESCRIPTION_LIMIT} rows={9} onChange={onChange} />
}

export function HighlightsStep({ selected, onChange }) {
  const { t } = useLang()
  const toggle = (key) => { if (selected.includes(key)) onChange(selected.filter((x) => x !== key)); else if (selected.length < HIGHLIGHT_COUNT) onChange([...selected, key]) }
  return (
    <div className="mx-auto grid min-h-full max-w-2xl content-center px-6 py-6">
      <Title title={t('لننتقل الآن إلى وصف مكانك', 'Next, let’s describe your place')} subtitle={t('اختر أمرين أساسيين يميزان مكانك. سنستخدمهما لبدء كتابة الوصف.', 'Choose two highlights. We will use them to start your description.')} />
      <div className="flex flex-wrap gap-3">
        {HIGHLIGHTS.map(([key, I, ar, en]) => {
          const on = selected.includes(key)
          return <button key={key} type="button" aria-pressed={on} onClick={() => toggle(key)} className={`flex items-center gap-2.5 rounded-full border px-5 py-3 font-medium transition ${on ? 'border-ink bg-black/[.04] ring-1 ring-ink' : 'border-black/20 hover:border-ink'}`}><I className="size-5 stroke-[1.5]" />{t(ar, en)}</button>
        })}
      </div>
    </div>
  )
}

function CheckBox({ checked, label, onChange }) {
  return <button type="button" role="checkbox" aria-checked={checked} aria-label={label} onClick={() => onChange(!checked)} className={`grid size-6 shrink-0 place-items-center rounded-md border transition ${checked ? 'border-ink bg-ink text-white' : 'border-black/40'}`}>{checked && <Check className="size-4" />}</button>
}

export function DiscountsStep({ draft, set }) {
  const { t } = useLang()
  const options = [
    ['launchDiscount', t('خصم افتتاحي', 'Launch discount'), t('يُطبَّق على السعر الأساسي حتى توقفه، ولا يشمل الأيام التي حددت لها سعرًا خاصًا.', 'Applies to your base price until you turn it off. Days with their own price are not included.')],
    ['lastMinuteDiscount', t('خصم الحجز في اللحظة الأخيرة', 'Last-minute discount'), t('للإقامات التي تبدأ خلال 7 أيام من يوم الحجز.', 'For stays starting within 7 days of booking.')],
  ]
  return (
    <div className="mx-auto grid min-h-full max-w-2xl content-center px-6 py-6">
      <Title title={t('إضافة خصومات', 'Add discounts')} subtitle={t('ساعد مكانك على الظهور وتلقي الحجوزات بشكل أسرع.', 'Help your place stand out and get booked faster.')} />
      <div className="space-y-3">
        {options.map(([key, title, text]) => {
          const value = draft[key]
          return (
            <div key={key} className="flex items-center gap-4 rounded-xl border border-black/20 p-4">
              <label className="flex w-20 shrink-0 items-center gap-1 rounded-lg border border-black/40 px-3 py-2.5 focus-within:border-ink"><input inputMode="numeric" className="w-full bg-transparent text-center outline-none" value={value.percent} onChange={(e) => set({ [key]: { ...value, percent: Math.min(+e.target.value.replace(/\D/g, '') || 0, 90) } })} aria-label={t(`نسبة ${title}`, `${title} percent`)} />%</label>
              <div className="min-w-0 flex-1"><div className="font-semibold">{title}</div><p className="mt-1 text-sm leading-6 text-ink/60">{text}</p></div>
              <CheckBox checked={value.on} label={title} onChange={(on) => set({ [key]: { ...value, on } })} />
            </div>
          )
        })}
      </div>
    </div>
  )
}

export function safetyNotes(draft, t) {
  const notes = []
  if (draft.privacy === 'room') notes.push(t('نوع الإقامة: غرفة خاصة مع أماكن مشتركة.', 'Stay type: private room with shared spaces.'))
  if (draft.privacy === 'shared') notes.push(t('نوع الإقامة: غرفة مشتركة.', 'Stay type: shared room.'))
  if (draft.safety.camera) notes.push(t('توجد كاميرا خارجية للمراقبة.', 'An exterior security camera is present.'))
  if (draft.safety.noise) notes.push(t('يوجد جهاز لقياس مستوى الضوضاء.', 'A noise decibel monitor is present.'))
  if (draft.safety.weapons) notes.push(t('يوجد سلاح في العقار.', 'There are weapons on the property.'))
  return notes
}

export function SafetyStep({ draft, set, permitRequired }) {
  const { t } = useLang()
  const items = [['camera', t('توجد كاميرا خارجية للمراقبة', 'Exterior security camera')], ['noise', t('يوجد جهاز لقياس مستوى الضوضاء بالديسيبل', 'Noise decibel monitor')], ['weapons', t('يوجد سلاح (أسلحة) في العقار', 'Weapons on the property')]]
  return (
    <div className="mx-auto max-w-2xl px-6 py-6">
      <Title title={t('مشاركة تفاصيل حول السلامة', 'Share safety details')} />
      <h2 className="mb-4 font-semibold">{t('هل يحتوي مكانك على أي من هذه العناصر؟', 'Does your place have any of these?')}</h2>
      <div className="space-y-4">{items.map(([key, label]) => <div key={key} className="flex items-center justify-between gap-4"><span>{label}</span><CheckBox checked={draft.safety[key]} label={label} onChange={(value) => set({ safety: { ...draft.safety, [key]: value } })} /></div>)}</div>
      <section className="mt-7 border-t border-black/10 pt-6">
        <h2 className="font-semibold">{t('تصريح الوحدة', 'Unit permit')}{permitRequired && ' *'}</h2>
        <p className="mt-1 text-sm leading-6 text-ink/60">{t('مستنداتك خاصة ولا يراها إلا فريق المراجعة.', 'Your documents are private and only seen by the review team.')}</p>
        <input className="input mt-3" dir="ltr" placeholder={t('رقم التصريح', 'Permit number')} aria-label={t('رقم التصريح', 'Permit number')} value={draft.permitNumber} onChange={(e) => set({ permitNumber: e.target.value })} />
        <div className="mt-3"><FileUpload purpose="permit" value={draft.permits} onChange={(permits) => set({ permits })} max={4} label={t('ارفع التصريح', 'Upload permit')} /></div>
      </section>
      <section className="mt-7 border-t border-black/10 pt-6 text-sm leading-7">
        <h2 className="text-base font-semibold">{t('أمور مهمة يجب معرفتها', 'Important things to know')}</h2>
        <p className="mt-2">{t('لا يُسمح باستخدام كاميرات المراقبة داخل المساحات الداخلية، ويجب الإفصاح عن جميع الكاميرات الخارجية.', 'Cameras are not allowed in indoor spaces, and all exterior cameras must be disclosed.')}</p>
        <p className="mt-3">{t('احرص على الالتزام بالأنظمة المحلية واطّلع على ', 'Make sure you follow local regulations and review the ')}<Link to="/terms" target="_blank" className="underline">{t('الشروط والأحكام', 'terms')}</Link>{t(' و', ' and ')}<Link to="/privacy" target="_blank" className="underline">{t('سياسة الخصوصية', 'privacy policy')}</Link>.</p>
      </section>
    </div>
  )
}
