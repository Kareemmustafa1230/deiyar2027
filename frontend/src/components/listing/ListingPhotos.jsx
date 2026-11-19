import { useEffect, useRef, useState } from 'react'
import { Camera, Check, Ellipsis, Images, LoaderCircle, Plus, Trash2, X } from 'lucide-react'
import { Img } from '../ui'
import { api } from '../../lib/api'
import { useLang } from '../../lib/i18n'

const ACCEPTED = ['image/jpeg', 'image/png', 'image/webp']
const MAX_FILE_BYTES = 15 * 1024 * 1024
const MAX_BATCH = 20

function UploadModal({ onClose, onUploaded }) {
  const { t, num } = useLang()
  const input = useRef(null)
  const [items, setItems] = useState([])
  const [dragging, setDragging] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [notice, setNotice] = useState('')
  const previews = useRef([])
  useEffect(() => () => previews.current.forEach((url) => URL.revokeObjectURL(url)), [])

  const add = (files) => {
    const list = [...files]
    const valid = list.filter((f) => ACCEPTED.includes(f.type) && f.size <= MAX_FILE_BYTES)
    setNotice(valid.length < list.length ? t('تم تخطي ملفات غير مدعومة أو أكبر من 15 ميجابايت.', 'Skipped files that are unsupported or larger than 15 MB.') : '')
    const next = valid.map((file) => { const preview = URL.createObjectURL(file); previews.current.push(preview); return { id: crypto.randomUUID(), file, preview, state: 'ready' } })
    setItems((current) => [...current, ...next].slice(0, MAX_BATCH))
  }
  const done = items.filter((i) => i.state === 'done').length
  const upload = async () => {
    setUploading(true); setNotice('')
    const urls = []
    let failed = false
    for (const item of items) {
      setItems((list) => list.map((x) => (x.id === item.id ? { ...x, state: 'uploading' } : x)))
      try {
        const [url] = await api.upload([item.file])
        urls.push(url)
        setItems((list) => list.map((x) => (x.id === item.id ? { ...x, state: 'done' } : x)))
      } catch {
        failed = true
        setItems((list) => list.map((x) => (x.id === item.id ? { ...x, state: 'failed' } : x)))
      }
    }
    setUploading(false)
    if (urls.length) onUploaded(urls)
    if (failed) { setItems((list) => list.filter((x) => x.state === 'failed')); setNotice(t('لم يكتمل رفع بعض الصور. حاول مرة أخرى.', 'Some photos did not upload. Please try again.')) } else onClose()
  }
  const subtitle = uploading ? t(`تم تحميل ${num(done)} من إجمالي ${num(items.length)} من العناصر`, `Uploaded ${done} of ${items.length} items`)
    : items.length ? t(`تم تحديد ${num(items.length)} عناصر`, `${items.length} items selected`) : t('لم يتم تحديد أي عناصر', 'No items selected')

  return (
    <div className="fixed inset-0 z-[1500] grid place-items-end bg-black/45 sm:place-items-center sm:p-5">
      <div role="dialog" aria-modal="true" aria-labelledby="upload-title" className="flex max-h-[94dvh] w-full max-w-xl flex-col overflow-hidden rounded-t-[2rem] bg-white shadow-float sm:rounded-[2rem]">
        <header className="flex shrink-0 items-center justify-between gap-3 px-5 py-4">
          <button type="button" onClick={onClose} disabled={uploading} className="grid size-10 place-items-center rounded-full hover:bg-black/5 disabled:opacity-40" aria-label={t('إغلاق', 'Close')}><X className="size-5" /></button>
          <div className="min-w-0 text-center"><h2 id="upload-title" className="font-bold">{t('تحميل صور', 'Upload photos')}</h2><p className="text-xs text-ink/55" aria-live="polite">{subtitle}</p></div>
          <button type="button" onClick={() => input.current?.click()} disabled={uploading} className="grid size-10 place-items-center rounded-full hover:bg-black/5 disabled:opacity-40" aria-label={t('إضافة صور أخرى', 'Add more photos')}><Plus className="size-5" /></button>
        </header>
        <input ref={input} type="file" multiple accept={ACCEPTED.join(',')} className="hidden" onChange={(e) => { add(e.target.files); e.target.value = '' }} />
        <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-5">
          {items.length === 0 ? (
            <div onDragOver={(e) => { e.preventDefault(); setDragging(true) }} onDragLeave={() => setDragging(false)} onDrop={(e) => { e.preventDefault(); setDragging(false); add(e.dataTransfer.files) }}
              className={`rounded-xl border-2 border-dashed px-6 py-10 text-center transition ${dragging ? 'border-ink bg-black/[.04]' : 'border-black/40'}`}>
              <Images className="mx-auto size-14 stroke-[1.25]" />
              <h3 className="mt-4 text-2xl font-bold">{t('السحب والإفلات', 'Drag and drop')}</h3>
              <p className="mt-3">{t('أو تصفَّح للبحث عن صور', 'or browse for photos')}</p>
              <button type="button" onClick={() => input.current?.click()} className="mt-4 rounded-2xl bg-[#222] px-8 py-3 font-semibold text-white hover:bg-black">{t('تصفُّح', 'Browse')}</button>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              {items.map((item) => (
                <div key={item.id} className="relative aspect-square overflow-hidden rounded-xl bg-black/5">
                  <img src={item.preview} alt="" className="h-full w-full object-cover" />
                  {item.state === 'ready' && <button type="button" onClick={() => setItems((list) => list.filter((x) => x.id !== item.id))} className="absolute start-2 top-2 grid size-9 place-items-center rounded-full bg-black text-white" aria-label={t('حذف الصورة', 'Remove photo')}><Trash2 className="size-4" /></button>}
                  {['uploading', 'done'].includes(item.state) && <span className="absolute inset-0 grid place-items-center bg-black/45 text-white">{item.state === 'done' ? <span className="grid size-9 place-items-center rounded-full border-2 border-white"><Check className="size-5" /></span> : <LoaderCircle className="size-8 animate-spin" />}</span>}
                </div>
              ))}
            </div>
          )}
          {notice && <p className="mt-3 text-sm text-coral">{notice}</p>}
        </div>
        <footer className="flex shrink-0 items-center justify-between border-t border-black/10 p-5">
          <button type="button" onClick={onClose} disabled={uploading} className="px-3 py-3 font-semibold disabled:opacity-40">{items.length ? t('إلغاء', 'Cancel') : t('تم', 'Done')}</button>
          <button type="button" onClick={upload} disabled={!items.length || uploading} className="min-w-28 rounded-2xl bg-[#222] px-8 py-3.5 font-semibold text-white hover:bg-black disabled:bg-black/10 disabled:text-ink/35">{uploading ? <LoaderCircle className="mx-auto size-5 animate-spin" /> : t('تحميل', 'Upload')}</button>
        </footer>
      </div>
    </div>
  )
}

function PhotoTile({ src, index, total, cover, dragging, onDragStart, onDropHere, onMove, onDelete }) {
  const { t } = useLang()
  const [menu, setMenu] = useState(false)
  const action = (label, run) => <button type="button" onClick={() => { setMenu(false); run() }} className="block w-full px-4 py-2.5 text-start text-sm font-medium hover:bg-black/[.05]">{label}</button>
  return (
    <div draggable onDragStart={onDragStart} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); onDropHere() }}
      className={`group relative cursor-grab overflow-hidden rounded-xl bg-black/5 active:cursor-grabbing ${cover ? 'col-span-2 aspect-[3/2]' : 'aspect-[3/2]'} ${dragging ? 'opacity-40' : ''}`}>
      <Img src={src} alt={t(`صورة رقم ${index + 1}`, `Photo ${index + 1}`)} className="pointer-events-none h-full w-full object-cover" />
      {cover && <span className="absolute start-3 top-3 rounded-md bg-white px-3 py-1.5 text-sm font-semibold shadow">{t('صورة الغلاف', 'Cover photo')}</span>}
      <button type="button" onClick={() => setMenu(!menu)} aria-expanded={menu} aria-label={t('خيارات الصورة', 'Photo options')} className="absolute end-3 top-3 grid size-9 place-items-center rounded-full bg-white shadow"><Ellipsis className="size-4" /></button>
      {menu && (
        <div className="absolute end-3 top-14 z-10 w-44 overflow-hidden rounded-xl bg-white py-1 shadow-float">
          {!cover && action(t('جعلها صورة الغلاف', 'Make cover photo'), () => onMove(index, 0))}
          {index > 0 && action(t('نقل للأمام', 'Move earlier'), () => onMove(index, index - 1))}
          {index < total - 1 && action(t('نقل للخلف', 'Move later'), () => onMove(index, index + 1))}
          {action(t('حذف', 'Delete'), onDelete)}
        </div>
      )}
    </div>
  )
}

/** Adds listing photos and lets the owner reorder them by dragging or from each photo's menu. */
export default function ListingPhotos({ images, minPhotos, onChange }) {
  const { t, num } = useLang()
  const [uploading, setUploading] = useState(false)
  const [dragIndex, setDragIndex] = useState(null)
  const move = (from, to) => {
    const next = [...images]
    const [photo] = next.splice(from, 1)
    next.splice(to, 0, photo)
    onChange(next)
  }
  const missing = Math.max(0, minPhotos - images.length)
  return (
    <div className="mx-auto max-w-2xl px-6 py-6">
      <div className="mb-6 flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold leading-tight md:text-3xl">{images.length ? t('هل أعجبك ترتيب الصور؟', 'Happy with the photo order?') : t('أضف بعض الصور لمكانك', 'Add some photos of your place')}</h1>
          <p className="mt-2 leading-7 text-ink/60">{images.length ? t('اسحب الصور لإعادة ترتيبها.', 'Drag photos to reorder them.') : t(`ستحتاج إلى ${num(minPhotos)} صور للبدء، ويمكنك إضافة المزيد أو إجراء تغييرات لاحقًا.`, `You need ${minPhotos} photos to start. You can add more or make changes later.`)}</p>
        </div>
        {images.length > 0 && <button type="button" onClick={() => setUploading(true)} className="grid size-11 shrink-0 place-items-center rounded-full bg-black/[.06] hover:bg-black/10" aria-label={t('إضافة صور', 'Add photos')}><Plus className="size-5" /></button>}
      </div>
      {images.length === 0 ? (
        <div className="grid min-h-96 place-items-center rounded-xl border border-dashed border-black/40 bg-black/[.03] p-8 text-center">
          <div><Camera className="mx-auto size-20 stroke-[1]" /><button type="button" onClick={() => setUploading(true)} className="mt-6 rounded-xl border border-black/10 bg-white px-6 py-3 font-semibold shadow-sm hover:border-ink">{t('إضافة صور', 'Add photos')}</button></div>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3">
            {images.map((src, i) => (
              <PhotoTile key={src} src={src} index={i} total={images.length} cover={i === 0} dragging={dragIndex === i}
                onDragStart={() => setDragIndex(i)} onDropHere={() => { if (dragIndex != null && dragIndex !== i) move(dragIndex, i); setDragIndex(null) }}
                onMove={move} onDelete={() => onChange(images.filter((_, k) => k !== i))} />
            ))}
            <button type="button" onClick={() => setUploading(true)} className="grid aspect-[3/2] place-items-center rounded-xl border border-dashed border-black/40 font-semibold hover:bg-black/[.03]"><span><Plus className="mx-auto mb-1 size-7" />{t('إضافة المزيد', 'Add more')}</span></button>
          </div>
          {missing > 0 && <p className="mt-4 text-sm font-medium text-coral">{t(`أضف ${num(missing)} صور أخرى للمتابعة.`, `Add ${missing} more photos to continue.`)}</p>}
        </>
      )}
      {uploading && <UploadModal onClose={() => setUploading(false)} onUploaded={(urls) => onChange([...images, ...urls])} />}
    </div>
  )
}
