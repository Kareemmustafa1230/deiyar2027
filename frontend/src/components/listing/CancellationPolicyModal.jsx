import { useEffect, useState } from 'react'
import { Check, X } from 'lucide-react'
import { Modal } from '../ui'
import { useLang } from '../../lib/i18n'

/** The policy a unit uses when none is chosen: the platform default, else the first one. */
export const effectivePolicy = (policies, id) => policies?.find((p) => p.id == id) || policies?.find((p) => p.isDefault) || policies?.[0] || null

/** Text stored on the unit and shown to guests: "مرن: عندما يقوم الضيف بإلغاء…". */
export const policyText = (p) => (p ? `${p.nameAr}: ${p.description}` : '')

function RecommendationTag({ value }) {
  const { t } = useLang()
  if (value > 0) return <span className="text-emerald-600">({t('موصى به', 'recommended')})</span>
  if (value < 0) return <span className="text-coral">({t('غير موصى به', 'not recommended')})</span>
  return null
}

/** Radio list of the platform policies, one line of rules each, Gathern style. */
export function PolicyOptions({ policies, value, onChange }) {
  const { t, n } = useLang()
  const chosen = effectivePolicy(policies, value)
  return (
    <div className="space-y-6">
      {policies.map((p) => {
        const on = chosen?.id === p.id
        return (
          <button type="button" key={p.id} onClick={() => onChange(p.id)} className="flex w-full items-start gap-3 text-start">
            <span className={`mt-1 grid size-6 shrink-0 place-items-center rounded-full border-2 ${on ? 'border-brand-700 bg-brand-700 text-white' : 'border-black/20'}`}>
              {on && <Check className="size-3.5" strokeWidth={3} />}
            </span>
            <span>
              <span className="flex flex-wrap items-center gap-2 text-lg font-semibold">{n(p)} <RecommendationTag value={p.recommendation} /></span>
              <span className="mt-1 block leading-7 text-ink/75">{p.description}</span>
              {!p.guestCanCancel && <span className="mt-1 block text-xs text-coral">{t('الضيف لا يستطيع إلغاء الحجز أو تغيير موعده.', 'Guests can’t cancel or change dates.')}</span>}
            </span>
          </button>
        )
      })}
    </div>
  )
}

/** "سياسة الإلغاء والاسترجاع" dialog: pick one policy, then save or discard. */
export default function CancellationPolicyModal({ open, onClose, policies, value, onSave }) {
  const { t } = useLang()
  const [draft, setDraft] = useState(value)
  useEffect(() => { if (open) setDraft(effectivePolicy(policies, value)?.id ?? null) }, [open, value, policies])
  const recommended = policies.find((p) => p.recommendation > 0)
  return (
    <Modal open={open} onClose={onClose} title={t('سياسة الإلغاء والاسترجاع', 'Cancellation & refund policy')}>
      <div className="max-h-[60vh] overflow-y-auto">
        {recommended && (
          <div className="mb-6 rounded-2xl bg-black/[.05] p-4 text-center leading-7">
            {t(`نلاحظ أن 78% من المضيفين المميزين (الذين لديهم حجوزات ومبيعات عالية) سياسة الإلغاء لديهم ${recommended.nameAr}`, `78% of top hosts (with the most bookings and sales) use the ${recommended.nameEn || recommended.nameAr} policy`)}
          </div>
        )}
        <h3 className="mb-5 text-xl font-bold">{t('سياسة الإلغاء', 'Cancellation policy')}</h3>
        <PolicyOptions policies={policies} value={draft} onChange={setDraft} />
      </div>
      <div className="mt-6 flex justify-center gap-3 border-t border-black/5 pt-5">
        <button type="button" className="btn-primary min-w-48" onClick={() => { onSave(draft); onClose() }}><Check className="size-4" />{t('حفظ التعديلات', 'Save changes')}</button>
        <button type="button" className="btn-ghost min-w-28 bg-coral/10 text-coral" onClick={onClose}><X className="size-4" />{t('إلغاء', 'Cancel')}</button>
      </div>
    </Modal>
  )
}
