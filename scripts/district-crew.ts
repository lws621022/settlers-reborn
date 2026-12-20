/** Alternative stress fixture. Staff the early sites, leave spare residents unassigned.
 * Tools for assigned workers enter the initial ledger via the ordinary constructor. */
export function districtCrew(count: number) {
  if (count < 100) throw Error('District fixture needs at least 100 residents')
  return { forester: 4, quarrier: 1, builder: 8, porter: 48, geologist: 1, general: count - 62 }
}
