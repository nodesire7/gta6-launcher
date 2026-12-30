import type { RuntimeProgress } from './types'

// The downloader reports cumulative bytes for all connections to the same file.
// A resumed transfer starts a new sample so cached bytes never count as speed.
export function createRuntimeRate() {
  let sample: RuntimeProgress | undefined
  let started = 0
  let rate: number | undefined
  return (next: RuntimeProgress, now: number): number | undefined => {
    if (!sample || next.id !== sample.id || next.message !== sample.message || next.total !== sample.total ||
        next.bytes === 0 || next.bytes < sample.bytes) {
      rate = undefined
    } else {
      const elapsed = now - started
      if (elapsed < 500) return rate
      rate = Math.round(1000 * (next.bytes - sample.bytes) / elapsed)
    }
    sample = next
    started = now
    return rate
  }
}
