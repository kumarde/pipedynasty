import { copy } from './copy'

export class DrawError extends Error {}

const MAX_TRIES = 100_000
const MIN_PEOPLE = 3

function randomInt(n: number): number {
  return crypto.getRandomValues(new Uint32Array(1))[0] % n
}

function shuffle<T>(items: T[]): T[] {
  const a = [...items]
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

/**
 * Pick giver -> receiver for every participant: nobody draws themselves and no
 * blocked [giver, receiver] pair happens. Blocks are one-way; pass both
 * directions for a two-way exclusion. Uses rejection sampling (shuffle until
 * valid), so every valid assignment is equally likely.
 */
export function draw(ids: number[], blockedPairs: [giver: number, receiver: number][]): Map<number, number> {
  if (ids.length < MIN_PEOPLE) throw new DrawError(copy.draw.tooFewPeople(MIN_PEOPLE))
  const blocked = new Set(blockedPairs.map(([g, r]) => `${g}:${r}`))
  const ok = (g: number, r: number) => g !== r && !blocked.has(`${g}:${r}`)

  for (let t = 0; t < MAX_TRIES; t++) {
    const receivers = shuffle(ids)
    if (ids.every((g, i) => ok(g, receivers[i]))) {
      return new Map(ids.map((g, i) => [g, receivers[i]]))
    }
  }
  throw new DrawError(copy.draw.impossible)
}
