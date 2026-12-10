// Thin fetch wrapper. In dev Vite proxies /api to the ASP.NET backend; set VITE_API_URL for other setups.
const BASE = import.meta.env.VITE_API_URL ?? ''

export const getToken = () => localStorage.getItem('token')

/** A random id kept per browser, sent at sign-in so admins can spot several accounts on one device. */
export function deviceId() {
  try {
    let id = localStorage.getItem('deviceId')
    if (!id) { id = crypto.randomUUID?.() || String(Math.random()).slice(2); localStorage.setItem('deviceId', id) }
    return id
  } catch { return '' }
}

export class ApiError extends Error {
  constructor(status, body) {
    super(body?.error || `HTTP ${status}`)
    this.status = status
    this.code = body?.error
    this.body = body
  }
}

async function request(method, path, body, withTotal = false) {
  const headers = {}
  const token = getToken()
  if (token) headers.Authorization = `Bearer ${token}`
  if (path.startsWith('/api/auth/')) headers['X-Device-Id'] = deviceId()
  let payload = body
  if (body && !(body instanceof FormData)) {
    headers['Content-Type'] = 'application/json'
    payload = JSON.stringify(body)
  }
  const res = await fetch(BASE + path, { method, headers, body: payload })
  const text = await res.text()
  const data = text ? JSON.parse(text) : null
  if (!res.ok) throw new ApiError(res.status, data)
  return withTotal ? { items: data || [], total: Number(res.headers.get('X-Total-Count') ?? data?.length ?? 0) } : data
}

export const api = {
  get: (p) => request('GET', p),
  /** One page of a paged list endpoint: { items, total } (total comes from the X-Total-Count header). */
  page: (p) => request('GET', p, undefined, true),
  post: (p, b) => request('POST', p, b ?? {}),
  put: (p, b) => request('PUT', p, b),
  del: (p) => request('DELETE', p),
  upload: (files) => {
    const fd = new FormData()
    for (const f of files) fd.append('files', f)
    return request('POST', '/api/uploads', fd)
  },
  /** Private files (IDs, permits, evidence): returns { files: [{id, url, contentType, fileName}], errors } */
  uploadPrivate: (files, purpose) => {
    const fd = new FormData()
    fd.append('purpose', purpose)
    for (const f of files) fd.append('files', f)
    return request('POST', '/api/files', fd)
  },
}

export const qs = (obj) => {
  const p = new URLSearchParams()
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null || v === '' || v === false || (Array.isArray(v) && !v.length)) continue
    p.set(k, Array.isArray(v) ? v.join(',') : v)
  }
  const s = p.toString()
  return s ? `?${s}` : ''
}

export const assetUrl = (u) => (u && u.startsWith('/uploads') ? BASE + u : u)
