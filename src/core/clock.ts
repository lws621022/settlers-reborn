export class FixedClock {
  readonly step = 1 / 20
  private accumulated = 0
  private tick = 0

  advance(seconds: number, update: (tick: number, dt: number) => void) {
    // Limit catch-up after a background tab resumes.
    this.accumulated += Math.min(0.25, Math.max(0, seconds))
    while (this.accumulated + 1e-10 >= this.step) {
      this.accumulated -= this.step
      update(++this.tick, this.step)
    }
  }
}
