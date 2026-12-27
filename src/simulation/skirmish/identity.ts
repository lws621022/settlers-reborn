/** Permanent slot ranges. Slot one retains all historical resident and site IDs.
 * The 900000 range is reserved for map objectives. Transport and task IDs
 * remain local to their owning WorkerSystem.
 */
export const maxFactions=8
export const residentOffset=(owner:number)=>(owner-1)*1_000_000
export const hallId=(owner:number)=>(owner-1)*100_000+1
export const hallColumn=(size:number,west:boolean)=>size/2+(west?-1:1)*(size===128?29:40)
