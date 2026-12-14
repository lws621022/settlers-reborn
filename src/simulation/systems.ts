import type { World } from '../world/model'
import { FixedClock } from '../core/clock'

export type SystemName = 'construction' | 'workers' | 'economy' | 'military'
export interface SimulationSystem {
  readonly name: SystemName
  update(world: World, tick: number, seconds: number): void
}

export class Simulation {
  private readonly clock = new FixedClock()
  speed: 0 | 1 | 2 | 4 = 1
  get alpha() { return this.clock.alpha }
  constructor(readonly world: World, private readonly systems: readonly SimulationSystem[] = []) {}

  checkpoint() { return { ...this.clock.checkpoint(), speed:this.speed } }

  resume(data: ReturnType<Simulation['checkpoint']>) {
    this.clock.resume(data)
    this.speed = data.speed
  }

  advance(seconds: number) {
    this.clock.advance(seconds, (tick, dt) => {
      for (const system of this.systems) system.update(this.world, tick, dt)
    }, this.speed)
  }
}
