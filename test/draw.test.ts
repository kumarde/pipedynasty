import { describe, expect, it } from 'vitest'
import { draw, DrawError } from '../src/draw'

const ids = (n: number) => Array.from({ length: n }, (_, i) => i + 1)

describe('draw', () => {
  it('always produces a valid assignment', () => {
    const people = ids(8)
    const excluded: [number, number][] = [[1, 2], [3, 4], [5, 6]]
    for (let run = 0; run < 1000; run++) {
      const m = draw(people, excluded)
      expect([...m.keys()].sort()).toEqual(people)                       // everyone gives
      expect([...m.values()].sort((a, b) => a - b)).toEqual(people)       // everyone receives once
      for (const [g, r] of m) {
        expect(g).not.toBe(r)
        for (const [a, b] of excluded) {
          expect([g, r].sort()).not.toEqual([a, b].sort())
        }
      }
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
})
