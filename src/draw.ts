export class DrawError extends Error {}

const MAX_TRIES = 100_000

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
 * excluded pair (in either direction) draws each other. Uses rejection sampling
 * (shuffle until valid), so every valid assignment is equally likely.
 */
export function draw(ids: number[], excluded: [number, number][]): Map<number, number> {
  if (ids.length < 3) throw new DrawError('Need at least 3 participants to draw.')
  const blocked = new Set(excluded.flatMap(([a, b]) => [`${a}:${b}`, `${b}:${a}`]))
  const ok = (g: number, r: number) => g !== r && !blocked.has(`${g}:${r}`)

  for (let t = 0; t < MAX_TRIES; t++) {
    const receivers = shuffle(ids)
    if (ids.every((g, i) => ok(g, receivers[i]))) {
      return new Map(ids.map((g, i) => [g, receivers[i]]))
    }
  }
  throw new DrawError("Couldn't find a valid draw. The exclusions are probably too strict.")
}
