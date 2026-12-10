const key = (userId) => `listing-draft:${userId}`

export const emptyDraft = {
  screen: 'landing',
  address: { short: '', unit: '', street: '', cityId: '', districtId: '', postal: '' },
  lat: null, lng: null, typeId: '', privacy: 'entire', exactLocation: false,
  capacity: 4, rooms: 1, beds: 1, bathrooms: 1, area: 100,
  lookupIds: [], images: [], title: '', highlights: [], description: '',
  basePrice: '500', weekendPercent: 0, weekdayPrices: ['', '', '', '', '', '', ''],
  launchDiscount: { on: false, percent: 20 }, lastMinuteDiscount: { on: false, percent: 12 },
  policyId: null,
  safety: { camera: false, noise: false, weapons: false }, permitNumber: '', permits: [],
  createdId: null,
}

export function readListingDraft(userId) {
  try {
    const saved = JSON.parse(localStorage.getItem(key(userId)) || 'null')
    return saved ? { ...emptyDraft, ...saved, address: { ...emptyDraft.address, ...saved.address } } : null
  } catch { return null }
}

export function saveListingDraft(userId, draft) {
  try { localStorage.setItem(key(userId), JSON.stringify(draft)) } catch { /* Private browsing: the draft lasts for this visit. */ }
}

export function clearListingDraft(userId) {
  try { localStorage.removeItem(key(userId)) } catch { /* Nothing was stored. */ }
}

/** One line of the address, built from whichever parts the owner filled in. */
export function addressLine(address, cityName, districtName) {
  return [...new Set([address.short, address.unit, address.street, districtName, cityName, address.postal].map((x) => x?.trim()).filter(Boolean))].join('، ')
}
