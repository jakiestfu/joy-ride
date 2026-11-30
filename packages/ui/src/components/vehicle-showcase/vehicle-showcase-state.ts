/** Use untransformed item centers so visual scaling cannot change selection. */
export function centeredVehicleIndex(centers: readonly number[], viewportCenter: number) {
  let nearest = -1,
    distance = Infinity;
  centers.forEach((center, index) => {
    const next = Math.abs(center - viewportCenter);
    if (next < distance) {
      nearest = index;
      distance = next;
    }
  });
  return nearest;
}
