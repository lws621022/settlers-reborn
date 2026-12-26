import type {WorkerSystem} from '../workers/system'
import type {Cell} from '../../world/hex'
import type {Settings} from './settings'
export class Commander {
  readonly enabled:boolean
  constructor(readonly s:WorkerSystem,readonly options:Settings,readonly goal:Cell){this.enabled=options.auto||s.owner!==1}
  think(_tick:number){}
}
