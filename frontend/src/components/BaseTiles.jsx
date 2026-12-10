import { useEffect, useState } from 'react'
import { TileLayer, useMap } from 'react-leaflet'
import { useLang } from '../lib/i18n'

const GOOGLE_KEY = import.meta.env.VITE_GOOGLE_MAPS_KEY
const OSM_TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'

let googleReady = null
let googleFailed = false
const failListeners = new Set()

function markGoogleFailed() {
  googleFailed = true
  failListeners.forEach((notify) => notify())
}

/** Loads the Google Maps JS API once, plus the Leaflet plugin that renders it as a layer. */
function loadGoogle(lang) {
  if (googleReady) return googleReady
  googleReady = new Promise((resolve, reject) => {
    const callback = '__diyarGoogleMapsReady'
    // Import the ES module build: the package's default (UMD) build expects a global `L`.
    window[callback] = () => import('leaflet.gridlayer.googlemutant/src/Leaflet.GoogleMutant.mjs').then((m) => resolve(m.default), reject)
    // Google calls this when the key is rejected (invalid, restricted, or Maps JavaScript API not enabled).
    window.gm_authFailure = markGoogleFailed
    const script = document.createElement('script')
    const params = new URLSearchParams({ key: GOOGLE_KEY, callback, loading: 'async', language: lang, region: 'SA' })
    script.src = `https://maps.googleapis.com/maps/api/js?${params}`
    script.async = true
    script.onerror = reject
    document.head.appendChild(script)
  })
  googleReady.catch(markGoogleFailed)
  return googleReady
}

function GoogleLayer() {
  const map = useMap()
  const { lang } = useLang()
  useEffect(() => {
    let layer
    let cancelled = false
    loadGoogle(lang)
      .then((GoogleMutant) => {
        if (cancelled || googleFailed) return
        layer = new GoogleMutant({ type: 'roadmap', maxZoom: 21 })
        layer.addTo(map)
      })
      .catch(() => {})
    return () => {
      cancelled = true
      if (layer) map.removeLayer(layer)
    }
  }, [map]) // eslint-disable-line react-hooks/exhaustive-deps
  return null
}

/** Base map layer: Google Maps when VITE_GOOGLE_MAPS_KEY is set, OpenStreetMap otherwise or if Google rejects the key. */
export default function BaseTiles() {
  const [failed, setFailed] = useState(googleFailed)
  useEffect(() => {
    const notify = () => setFailed(true)
    failListeners.add(notify)
    return () => failListeners.delete(notify)
  }, [])
  if (GOOGLE_KEY && !failed) return <GoogleLayer />
  return <TileLayer url={OSM_TILES} attribution="&copy; OpenStreetMap contributors" />
}
