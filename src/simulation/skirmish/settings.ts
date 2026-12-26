import {z} from 'zod'
import cfg from '../../data/skirmish.json'
const culture=z.enum(['amber','cliff']),difficulty=z.enum(['easy','normal','hard'])
export const settings=z.strictObject({
  seed:z.int().min(0).max(4294967295),size:z.literal([128,256]),swap:z.boolean(),
  nations:z.tuple([culture,culture]),levels:z.tuple([difficulty,difficulty]),
  opening:z.enum(['standard','rich']),goal:z.literal('center'),auto:z.boolean(),equal:z.boolean()
})
export type Settings=z.infer<typeof settings>
export function defaults():Settings{
  return {seed:808,size:128,swap:false,nations:['amber','cliff'],levels:['normal','normal'],opening:'standard',goal:'center',auto:false,equal:false}
}
export function nation(options:Settings,id:number){return cfg.teams[options.nations[id-1]]}
