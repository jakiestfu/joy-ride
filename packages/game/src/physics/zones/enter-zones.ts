/** Fire once per entry, then re-arm only after leaving the zone. */
export class EnterZones<T> {
  private inside = new Set<T>();

  update(hits: Iterable<T>, onEnter: (zone: T) => void) {
    const next = new Set(hits);
    for (const zone of next) if (!this.inside.has(zone)) onEnter(zone);
    this.inside = next;
  }

  clear() {
    this.inside.clear();
  }
}
