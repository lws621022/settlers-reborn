export class FixedClock {
  readonly step = 1 / 20
  private accumulated = 0
  private tick = 0
  get alpha() { return Math.max(0, this.accumulated / this.step) }

  private updating = false

  checkpoint() {
    if (this.updating) throw Error('請在模擬步進完成後存檔')
    return { tick:this.tick, remainder:this.accumulated }
  }

  resume({tick,remainder}:ReturnType<FixedClock['checkpoint']>) {
    this.tick=tick
    this.accumulated=remainder
  }

  advance(seconds: number, update: (tick: number, dt: number) => void, speed = 1) {
    // Limit catch-up after a background tab resumes.
    this.accumulated += Math.min(0.25, Math.max(0, seconds)) * speed
    while (this.accumulated + 1e-10 >= this.step) {
      this.accumulated -= this.step
      this.updating = true
      try { update(++this.tick, this.step) } finally { this.updating = false }
    }
  }
}
