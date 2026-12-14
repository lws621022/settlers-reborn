import type { Game, ViewState } from './schema'

export interface GameAccess {
  current(): Game
  view(): ViewState
  thumbnail(): string | undefined
  freeze(value: boolean): void
  load(game: Game, view?: ViewState): void
  newGame(): void
}
