import { useEffect, useState } from 'react'
import { Check, Code2, Copy, Ellipsis, Mail, MessageSquareText } from 'lucide-react'
import { Img, Modal } from './ui'
import { assetUrl } from '../lib/api'
import { useToast } from '../lib/store'
import { useLang } from '../lib/i18n'

const brandPaths = {
  whatsapp: 'M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z',
  messenger: 'M.001 11.639C.001 4.949 5.241 0 12.001 0S24 4.95 24 11.639c0 6.689-5.24 11.638-12 11.638-1.21 0-2.38-.16-3.47-.46a.96.96 0 00-.64.05l-2.39 1.05a.96.96 0 01-1.35-.85l-.07-2.14a.97.97 0 00-.32-.68A11.39 11.389 0 01.002 11.64zm8.32-2.19l-3.52 5.6c-.35.53.32 1.139.82.75l3.79-2.87c.26-.2.6-.2.87 0l2.8 2.1c.84.63 2.04.4 2.6-.48l3.52-5.6c.35-.53-.32-1.13-.82-.75l-3.79 2.87c-.25.2-.6.2-.86 0l-2.8-2.1a1.8 1.8 0 00-2.61.48z',
  facebook: 'M9.101 23.691v-7.98H6.627v-3.667h2.474v-1.58c0-4.085 1.848-5.978 5.858-5.978.401 0 .955.042 1.468.103a8.68 8.68 0 0 1 1.141.195v3.325a8.623 8.623 0 0 0-.653-.036 26.805 26.805 0 0 0-.733-.009c-.707 0-1.259.096-1.675.309a1.686 1.686 0 0 0-.679.622c-.258.42-.374.995-.374 1.752v1.297h3.919l-.386 2.103-.287 1.564h-3.246v8.245C19.396 23.238 24 18.179 24 12.044c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.628 3.874 10.35 9.101 11.647Z',
  x: 'M18.901 1.153h3.68l-8.04 9.19L24 22.846h-7.406l-5.8-7.584-6.638 7.584H.474l8.6-9.83L0 1.154h7.594l5.243 6.932ZM17.61 20.644h2.039L6.486 3.24H4.298Z',
}

const Brand = ({ name }) => <svg viewBox="0 0 24 24" className="size-6 fill-current" aria-hidden="true"><path d={brandPaths[name]} /></svg>

const escapeHtml = (s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const isPhone = () => /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)
const COPIED_MS = 2000

/** Share dialog for a property page: copy, messaging apps, social networks, embed code and the device's own share sheet. */
export default function ShareModal({ property: p, open, onClose }) {
  const { t, num } = useLang()
  const toast = useToast()
  const [copied, setCopied] = useState(null)
  useEffect(() => {
    if (!copied) return
    const id = setTimeout(() => setCopied(null), COPIED_MS)
    return () => clearTimeout(id)
  }, [copied])

  const url = `${window.location.origin}/property/${p.id}`
  const link = encodeURIComponent(url)
  const message = t(`شاهد ${p.title} على ديار`, `Take a look at ${p.title} on Diyar`)
  const text = encodeURIComponent(message)
  const body = encodeURIComponent(`${message}\n${url}`)
  const image = p.images?.[0] ? new URL(assetUrl(p.images[0]), window.location.origin).href : null
  const embedCode = `<a href="${url}" target="_blank" rel="noopener">${image ? `<img src="${image}" alt="${escapeHtml(p.title)}" width="320" /><br />` : ''}${escapeHtml(p.title)}</a>`

  const copy = async (key, value, done) => {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(key)
      toast(done)
      return true
    } catch {
      toast(t('تعذّر النسخ، حاول مرة أخرى', 'Could not copy, try again'), 'error')
      return false
    }
  }
  const openMessenger = async () => {
    if (isPhone()) { window.location.href = `fb-messenger://share/?link=${link}`; return }
    if (await copy('messenger', url, t('تم نسخ الرابط، الصقه في ماسنجر', 'Link copied, paste it in Messenger'))) window.open('https://www.messenger.com/', '_blank', 'noopener,noreferrer')
  }

  const count = (value, one, many) => `${num(value)} ${value === 1 ? one : many}`
  const beds = (p.singleBeds || 0) + (p.doubleBeds || 0)
  const summary = [
    p.title, p.rating > 0 && `★ ${num(p.rating.toFixed(1))}`,
    p.rooms > 0 && count(p.rooms, t('غرفة', 'room'), t('غرف', 'rooms')),
    beds > 0 && count(beds, t('سرير', 'bed'), t('أسرّة', 'beds')),
    p.bathrooms > 0 && count(p.bathrooms, t('حمام', 'bath'), t('حمامات', 'baths')),
  ].filter(Boolean).join(' · ')

  const options = [
    { key: 'copy', icon: copied === 'copy' ? <Check className="size-6 text-mint" /> : <Copy className="size-6" />, label: copied === 'copy' ? t('تم النسخ', 'Copied') : t('نسخ الرابط', 'Copy link'), onClick: () => copy('copy', url, t('تم نسخ الرابط', 'Link copied')) },
    { key: 'email', icon: <Mail className="size-6" />, label: t('البريد الإلكتروني', 'Email'), href: `mailto:?subject=${text}&body=${body}` },
    { key: 'sms', icon: <MessageSquareText className="size-6" />, label: t('الرسائل', 'Messages'), href: `sms:?&body=${body}` },
    { key: 'whatsapp', icon: <Brand name="whatsapp" />, label: 'WhatsApp', href: `https://wa.me/?text=${body}`, external: true },
    { key: 'messenger', icon: <Brand name="messenger" />, label: 'Messenger', onClick: openMessenger },
    { key: 'facebook', icon: <Brand name="facebook" />, label: 'Facebook', href: `https://www.facebook.com/sharer/sharer.php?u=${link}`, external: true },
    { key: 'x', icon: <Brand name="x" />, label: 'X', href: `https://twitter.com/intent/tweet?text=${text}&url=${link}`, external: true },
    { key: 'embed', icon: copied === 'embed' ? <Check className="size-6 text-mint" /> : <Code2 className="size-6" />, label: copied === 'embed' ? t('تم النسخ', 'Copied') : t('تضمين', 'Embed'), onClick: () => copy('embed', embedCode, t('تم نسخ كود التضمين', 'Embed code copied')) },
    navigator.share && { key: 'more', icon: <Ellipsis className="size-6" />, label: t('مزيد من الخيارات', 'More options'), onClick: () => navigator.share({ title: p.title, text: message, url }).catch(() => {}) },
  ].filter(Boolean)

  const optionClass = 'flex min-h-16 w-full items-center gap-3.5 rounded-2xl border border-black/15 px-4 py-3 text-start font-medium text-ink transition hover:border-ink hover:bg-sand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500'

  return (
    <Modal open={open} onClose={onClose} title={t('مشاركة هذا المكان', 'Share this place')}>
      <div className="mb-6 flex items-center gap-4">
        <Img src={p.images?.[0]} className="size-16 shrink-0 rounded-xl object-cover" />
        <p className="min-w-0 text-sm leading-6 text-ink/75">{summary}</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {options.map((o) => (o.href
          ? <a key={o.key} href={o.href} className={optionClass} {...(o.external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>{o.icon}<span>{o.label}</span></a>
          : <button key={o.key} type="button" className={optionClass} onClick={o.onClick}>{o.icon}<span>{o.label}</span></button>))}
      </div>
    </Modal>
  )
}
