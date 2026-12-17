import { describe, expect, it } from 'vitest'
import { draw, DrawError } from '../src/draw'

const ids = (n: number) => Array.from({ length: n }, (_, i) => i + 1)
const bothWays = (pairs: [number, number][]): [number, number][] => pairs.flatMap(([a, b]): [number, number][] => [[a, b], [b, a]])

describe('draw', () => {
  it('always produces a valid assignment', () => {
    const people = ids(8)
    const blocked = bothWays([[1, 2], [3, 4], [5, 6]])
    for (let run = 0; run < 1000; run++) {
      const m = draw(people, blocked)
      expect([...m.keys()].sort()).toEqual(people)                       // everyone gives
      expect([...m.values()].sort((a, b) => a - b)).toEqual(people)       // everyone receives once
      for (const [g, r] of m) {
        expect(g).not.toBe(r)
        for (const [bg, br] of blocked) expect([g, r]).not.toEqual([bg, br])
      }
    }
  })

  it('blocks only the given direction for a one-way exclusion', () => {
    let reverseSeen = false
    for (let run = 0; run < 2000; run++) {
      const m = draw(ids(4), [[1, 2]])
      expect(m.get(1)).not.toBe(2)
      if (m.get(2) === 1) reverseSeen = true
    }
    expect(reverseSeen).toBe(true)
  })

  it('blocks both directions for a two-way exclusion', () => {
    for (let run = 0; run < 2000; run++) {
      const m = draw(ids(4), bothWays([[1, 2]]))
      expect(m.get(1)).not.toBe(2)
      expect(m.get(2)).not.toBe(1)
    }
  })

  it('reaches every valid assignment for a small group', () => {
    // 4 people with no exclusions have 9 derangements; all should show up.
    const seen = new Set<string>()
    for (let run = 0; run < 2000; run++) seen.add(JSON.stringify([...draw(ids(4), [])]))
    expect(seen.size).toBe(9)
  })

  it('rejects fewer than 3 people', () => {
    expect(() => draw(ids(2), [])).toThrow(DrawError)
  })

  it('rejects impossible exclusions', () => {
    // Person 1 can't give to anyone.
    expect(() => draw(ids(3), [[1, 2], [1, 3]])).toThrow(DrawError)
  })

  it('leaves room when one-way exclusions still leave a giver', () => {
    // 2 and 3 can't give to 1, so 4 always must.
    for (let run = 0; run < 200; run++) expect(draw(ids(4), [[2, 1], [3, 1]]).get(4)).toBe(1)
  })
})
