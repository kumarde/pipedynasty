import { describe, expect, it } from 'vitest'
import { addressLines, loadAddress, parseAddress } from '../src/address'

const us = { line1: '1 Main St', line2: '', city: 'Springfield', region: 'il', postal: '62701', country: 'USA' }

describe('parseAddress', () => {
  it('accepts and normalizes a US address', () => {
    const r = parseAddress({ ...us, line1: '  1   Main\nSt ' })
    expect(r).toEqual({
      ok: true,
      address: { line1: '1 Main St', line2: '', city: 'Springfield', region: 'IL', postal: '62701', country: 'United States' },
    })
  })

  it('accepts ZIP+4', () => {
    expect(parseAddress({ ...us, postal: '62701-1234' }).ok).toBe(true)
  })

  it('treats all-blank input as clearing the address', () => {
    expect(parseAddress({ line1: ' ', city: '', country: '' })).toEqual({ ok: true, address: null })
  })

  it('requires street, city and country', () => {
    const r = parseAddress({ line2: 'Apt 2' })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.errors).toHaveLength(3)
  })

  it('rejects a bad US state or ZIP', () => {
    const r = parseAddress({ ...us, region: 'Illinoisy', postal: '6270' })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.errors).toHaveLength(2)
  })

  it('is lenient outside the US', () => {
    const uk = { line1: 'Rose Cottage', city: 'London', postal: 'SW1A 1AA', country: 'United Kingdom' }
    expect(parseAddress(uk).ok).toBe(true)
    expect(parseAddress({ ...uk, postal: '' }).ok).toBe(true)
    expect(parseAddress({ ...uk, postal: '<script>' }).ok).toBe(false)
  })

  it('rejects overlong fields', () => {
    expect(parseAddress({ ...us, line1: 'x'.repeat(101) }).ok).toBe(false)
  })
})

describe('loadAddress / addressLines', () => {
  it('round-trips and formats', () => {
    const r = parseAddress({ ...us, line2: 'Apt 2' })
    if (!r.ok || !r.address) throw new Error('expected valid')
    const a = loadAddress(JSON.stringify(r.address))!
    expect(addressLines(a)).toEqual(['1 Main St', 'Apt 2', 'Springfield, IL 62701', 'United States'])
  })

  it('ignores missing or corrupt data', () => {
    expect(loadAddress(null)).toBeNull()
    expect(loadAddress('not json')).toBeNull()
    expect(loadAddress('42')).toBeNull()
  })
})
