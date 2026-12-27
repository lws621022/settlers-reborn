import {maxFactions} from '../skirmish/identity'
import {z} from 'zod'
import cfg from '../../data/military.json'
import type {Cell} from '../../world/hex'
const n=z.int().nonnegative(),id=n.positive(),team=n.max(2),cell=z.strictObject({col:n,row:n})
const role=z.enum(['swordsman','archer'])
const action=z.enum(['move','attack','advance','guard','patrol','stop','retreat','enter','leave'])
const unit=z.strictObject({
  id,owner:id.max(2),role,hp:id,ready:n,lastShot:n,hit:n,
  state:z.enum(['Idle','Moving','Guarding','Patrolling','Pursuing','Attacking','Cooldown','Retreating','Garrisoned']),
  action,dest:cell,anchor:cell,origin:cell,target:n,station:n,inside:z.boolean(),wave:n,acted:n
})
const post=z.strictObject({id,cell,kind:z.enum(['watchtower','frontierFort']),owner:team,hp:n,
  captor:team,progress:n,contested:z.boolean(),fixed:z.boolean()})
const training=z.strictObject({id,role,site:id,resident:n,spot:cell.nullable(),work:n,paused:z.boolean()})
const command=z.discriminatedUnion('type',[
 z.strictObject({type:z.literal('train'),site:id,role}),
 z.strictObject({type:z.literal(['pause','cancel','first']),order:id}),
 z.strictObject({type:z.literal('rally'),site:id,cell}),
 z.strictObject({type:z.literal('group'),slot:id.max(9),ids:z.array(id)}),
 z.strictObject({type:z.literal('march'),action,ids:z.array(id),cell,formation:z.enum(['line','square']),target:n})
])
export const armySchema=z.strictObject({
  mode:z.enum(['peace','trial','quick','scale']),teams:z.array(z.strictObject({id:n.max(maxFactions),name:z.string(),color:n,hostile:z.array(id)})).max(maxFactions+1),
  units:z.array(unit),posts:z.array(post),queue:z.array(training),serial:n,rallies:z.array(z.strictObject({site:id,cell})),
  orders:z.array(command),groups:z.array(z.array(id)).length(10),
  fallen:z.array(z.strictObject({id,owner:id.max(2),role,cell,direction:n.max(5),tick:n,state:z.literal('Dead')})),
  shots:z.array(z.strictObject({from:cell,to:cell,tick:n})),hits:n,hold:n,winner:team,begin:n,
  opponents:n,losses:z.strictObject({sword:n,bow:n}),trained:z.strictObject({sword:n,bow:n})
})
export type Army=z.infer<typeof armySchema>
// The live v5 roster has no progression modifiers. An extension is keyed by the
// permanent resident ID, never by the position of the unit in Army.units.
// Persisting it requires its own schema, migration and equipment ledger rules.
export interface ServiceExtension {
  readonly rank: number
  readonly experience: number
  readonly morale: number
  readonly equipment: ReadonlyMap<string, import('../../world/model').Material>
}
export type ServiceRecords<T extends ServiceExtension> = ReadonlyMap<Unit['id'], T>
export type Unit=z.infer<typeof unit>
export type Post=z.infer<typeof post>
export type Command=z.infer<typeof command>
export type Role=Unit['role']
export const weapon=(r:Role)=>cfg.units[r].weapon as 'sword'|'bow'
export const point=({col,row}:Cell)=>({col,row})
export function initial(mode:Army['mode']):Army{
  return {mode,teams:structuredClone(cfg.teams),units:[],posts:[],queue:[],rallies:[],serial:0,orders:[],
    groups:Array.from({length:10},()=>[]),fallen:[],shots:[],hits:0,hold:0,winner:0,begin:0,opponents:0,
    losses:{sword:0,bow:0},trained:{sword:0,bow:0}}
}
