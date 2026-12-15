import { copy } from './copy'

/** A mailing address. Stored as JSON in participants.address; NULL means "not given". */
export type Address = {
  line1: string
  line2: string
  city: string
  region: string // state / province
  postal: string
  country: string
}

export const ADDRESS_FIELDS = ['line1', 'line2', 'city', 'region', 'postal', 'country'] as const

export const ADDRESS_MAX: Record<keyof Address, number> = {
  line1: 100, line2: 100, city: 60, region: 60, postal: 12, country: 60,
}

export const EMPTY_ADDRESS: Address = { line1: '', line2: '', city: '', region: '', postal: '', country: '' }

const US_ALIASES = new Set(['us', 'usa', 'unitedstates', 'unitedstatesofamerica', 'america'])
const US_REGIONS = new Set(
  ('AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR '
    + 'PA RI SC SD TN TX UT VT VA WA WV WI WY DC PR VI GU AS MP AA AE AP').split(' '),
)
const LETTER = /\p{L}/u
const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u

const isUS = (country: string) => US_ALIASES.has(country.toLowerCase().replace(/[^a-z]/g, ''))

/** Single line, no control characters, whitespace collapsed. */
const clean = (s: string | undefined) => (s ?? '').replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/\s+/g, ' ').trim()

export type AddressResult =
  | { ok: true; address: Address | null } // null: every field was blank, i.e. clear the address
  | { ok: false; address: Address; errors: string[] }

/** Cleans, normalizes and validates submitted address fields. */
export function parseAddress(input: Partial<Record<keyof Address, string>>): AddressResult {
  const a = Object.fromEntries(ADDRESS_FIELDS.map((k) => [k, clean(input[k])])) as Address
  if (ADDRESS_FIELDS.every((k) => !a[k])) return { ok: true, address: null }

  const t = copy.address.errors
  const errors: string[] = []
  for (const k of ADDRESS_FIELDS) {
    if (a[k].length > ADDRESS_MAX[k]) errors.push(t.tooLong(copy.address.labels[k], ADDRESS_MAX[k]))
  }
  if (!a.line1) errors.push(t.line1Required)
  else if (a.line1.length < 3 || !LETTER_OR_DIGIT.test(a.line1)) errors.push(t.line1Invalid)
  if (!a.city) errors.push(t.cityRequired)
  else if (!LETTER.test(a.city)) errors.push(t.cityInvalid)
  if (!a.country) errors.push(t.countryRequired)

  if (isUS(a.country)) {
    a.country = 'United States'
    a.region = a.region.toUpperCase()
    a.postal = a.postal.replace(/\s/g, '')
    if (!US_REGIONS.has(a.region)) errors.push(t.usState)
    if (!/^\d{5}(-\d{4})?$/.test(a.postal)) errors.push(t.usZip)
  } else if (a.postal && !/^[\p{L}\p{N}][\p{L}\p{N} -]*$/u.test(a.postal)) {
    errors.push(t.postalInvalid)
  }

  return errors.length ? { ok: false, address: a, errors } : { ok: true, address: a }
}

/** Reads a stored address; anything unreadable counts as no address. */
export function loadAddress(json: string | null | undefined): Address | null {
  if (!json) return null
  try {
    const v = JSON.parse(json)
    if (!v || typeof v !== 'object') return null
    return Object.fromEntries(ADDRESS_FIELDS.map((k) => [k, typeof v[k] === 'string' ? v[k] : ''])) as Address
  } catch {
    return null
  }
}

/** Display lines, e.g. ["1 Main St", "Apt 2", "Springfield, IL 62701", "United States"]. */
export function addressLines(a: Address): string[] {
  const cityLine = [a.city, [a.region, a.postal].filter(Boolean).join(' ')].filter(Boolean).join(', ')
  return [a.line1, a.line2, cityLine, a.country].filter(Boolean)
}
