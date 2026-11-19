import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { MapContainer, Marker, Popup, TileLayer, useMap, useMapEvents, Circle } from 'react-leaflet'
import L from 'leaflet'
import { Img, RatingPill } from './ui'
import { useLang } from '../lib/i18n'

const tiles = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
const HOUSE_ICON = '<svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>'

/** A map pin with a house icon and an optional label. */
export const housePin = (label = '', classes = '') => L.divIcon({ html: `<div class="price-pin ${classes}">${HOUSE_ICON}${label ? `<span>${label}</span>` : ''}</div>`, className: '', iconSize: [0, 0] })

function Fit({ points }) {
  const map = useMap()
  const key = points.map((p) => p.join()).join('|')
  useEffect(() => {
    if (!points.length) return
    if (points.length === 1) map.setView(points[0], 13)
    else map.fitBounds(points, { padding: [40, 40], maxZoom: 13 })
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps
  return null
}

function BoundsWatcher({ onBounds }) {
  useMapEvents({
    moveend: (e) => {
      const b = e.target.getBounds()
      onBounds?.([b.getWest(), b.getSouth(), b.getEast(), b.getNorth()].map((v) => v.toFixed(4)).join(','))
    },
  })
  return null
}

const PIN_WIDTH = 104
const PIN_HEIGHT = 36
const MAX_MAP_ZOOM = 18
const FIT_PADDING = [70, 70]

/** Groups places whose price pins would touch at the given zoom. */
function groupPins(map, items, zoom) {
  const groups = []
  items.forEach((item) => {
    const point = map.project([item.lat, item.lng], zoom)
    const group = groups.find((g) => Math.abs(g.x - point.x) < PIN_WIDTH && Math.abs(g.y - point.y) < PIN_HEIGHT)
    if (!group) { groups.push({ x: point.x, y: point.y, items: [item] }); return }
    group.x = (group.x * group.items.length + point.x) / (group.items.length + 1)
    group.y = (group.y * group.items.length + point.y) / (group.items.length + 1)
    group.items.push(item)
  })
  return groups.map((g) => ({ ...g, center: map.unproject([g.x, g.y], zoom) }))
}

/** Shows one pin per place, and a counted pin where places are too close to read. Selecting a counted pin zooms in. */
export function ClusteredMarkers({ items, active, renderItem }) {
  const { t, num, money } = useLang()
  const map = useMap()
  const [zoom, setZoom] = useState(map.getZoom())
  useMapEvents({ zoomend: () => setZoom(map.getZoom()) })
  const groups = useMemo(() => groupPins(map, items, zoom), [map, items, zoom])
  return groups.map((group) => {
    if (group.items.length === 1) return renderItem(group.items[0])
    const count = group.items.length
    const bounds = L.latLngBounds(group.items.map((p) => [p.lat, p.lng]))
    const samePlace = zoom >= MAX_MAP_ZOOM || bounds.getNorthEast().distanceTo(bounds.getSouthWest()) < 1
    const hasActive = group.items.some((p) => p.id === active)
    const label = t(count === 2 ? 'مكانان' : `${num(count)} ${count <= 10 ? 'أماكن' : 'مكان'}`, `${num(count)} places`)
    const zoomIn = () => { if (!samePlace) map.flyTo(bounds.getCenter(), Math.min(MAX_MAP_ZOOM, Math.max(map.getBoundsZoom(bounds, false, L.point(FIT_PADDING)), zoom + 1)), { duration: 0.5 }) }
    return (
      <Marker key={group.items.map((p) => p.id).join('|')} position={group.center} zIndexOffset={hasActive ? 1000 : 500} eventHandlers={{ click: zoomIn }}
        title={label} alt={label} icon={housePin(label, `cluster ${hasActive ? 'active' : ''}`)}>
        {samePlace && (
          <Popup closeButton={false} minWidth={240}>
            <ul className="max-h-64 w-60 divide-y divide-black/5 overflow-y-auto">
              {group.items.map((p) => <li key={p.id}><Link to={`/property/${p.id}`} className="flex items-center gap-2.5 p-2 text-ink"><Img src={p.images?.[0]} className="size-12 shrink-0 rounded-lg" /><span className="min-w-0"><span className="block truncate font-semibold">{p.title}</span><span className="text-xs font-bold">{money(p.price)}</span></span></Link></li>)}
            </ul>
          </Popup>
        )}
      </Marker>
    )
  })
}

/** Search map with price pins (spec §3: price shown on the pin, popup with photos & a link to the listing). */
export default function MapView({ items, active, onBounds, className = '' }) {
  const { money, n, t } = useLang()
  const points = useMemo(() => items.map((p) => [p.lat, p.lng]), [items])
  return (
    <MapContainer center={[24.7, 46.7]} zoom={6} scrollWheelZoom className={`h-full w-full ${className}`} zoomControl={false}>
      <TileLayer url={tiles} attribution="&copy; OpenStreetMap contributors" />
      <Fit points={points} />
      {onBounds && <BoundsWatcher onBounds={onBounds} />}
      <ClusteredMarkers items={items} active={active} renderItem={(p) => (
        <Marker
          key={p.id}
          position={[p.lat, p.lng]}
          zIndexOffset={active === p.id ? 1000 : 0}
          icon={housePin(money(p.price), active === p.id ? 'active' : '')}
        >
          <Popup closeButton={false} minWidth={240}>
            <Link to={`/property/${p.id}`} className="block w-60 text-ink">
              <Img src={p.images?.[0]} className="h-32 w-full" />
              <div className="p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="line-clamp-1 font-semibold">{p.title}</span>
                  <RatingPill value={p.rating} dark />
                </div>
                <div className="mt-1 text-xs text-ink/50">{n(p.district)} · {p.area}م² · {p.rooms} {t('غرف', 'rooms')}</div>
                <div className="mt-1 font-bold">{money(p.price)} <span className="text-xs font-normal text-ink/50">/ {t('ليلة', 'night')}</span></div>
              </div>
            </Link>
          </Popup>
        </Marker>
      )} />
    </MapContainer>
  )
}

export function PlaceMap({ lat, lng, exact, className = '' }) {
  return (
    <MapContainer center={[lat, lng]} zoom={exact ? 15 : 13} scrollWheelZoom={false} className={className}>
      <TileLayer url={tiles} attribution="&copy; OpenStreetMap contributors" />
      {exact ? (
        <Marker position={[lat, lng]} icon={housePin('', 'active')} />
      ) : (
        <Circle center={[lat, lng]} radius={900} pathOptions={{ color: '#357a9c', fillColor: '#4190b5', fillOpacity: 0.15 }} />
      )}
    </MapContainer>
  )
}

function Clicker({ onChange }) {
  useMapEvents({ click: (e) => onChange({ lat: +e.latlng.lat.toFixed(6), lng: +e.latlng.lng.toFixed(6) }) })
  return null
}

function Recenter({ value }) {
  const map = useMap()
  useEffect(() => { if (value?.lat) map.setView([value.lat, value.lng], Math.max(map.getZoom(), 11)) }, [value?.lat, value?.lng]) // eslint-disable-line react-hooks/exhaustive-deps
  return null
}

/** Click-to-place picker used by the host wizard. */
export function PickMap({ value, onChange, className = '' }) {
  return (
    <MapContainer center={value?.lat ? [value.lat, value.lng] : [24.7, 46.7]} zoom={value?.lat ? 13 : 5} className={className}>
      <TileLayer url={tiles} attribution="&copy; OpenStreetMap contributors" />
      <Clicker onChange={onChange} />
      <Recenter value={value} />
      {value?.lat && <Marker position={[value.lat, value.lng]} icon={L.divIcon({ html: '<div class="price-pin active">📍</div>', className: '', iconSize: [0, 0] })} />}
    </MapContainer>
  )
}
