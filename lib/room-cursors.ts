import type { Person } from "./room-session";

// Subscribers are limited to the cursor overlay. The toolbar depends only
// on membership and colour changes, never on per-frame coordinates.
export class RoomCursors {
  private listeners = new Set<() => void>();
  private positions = new Map<string, { x: number; y: number; seen: number }>();
  private people: Person[] = [];
  private snapshot: Person[] = [];
  private frame = 0;

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  read = () => this.snapshot;

  move(id: string, x: number, y: number) {
    this.positions.set(id, { x, y, seen: Date.now() });
    if (!this.frame) this.frame = requestAnimationFrame(this.publish);
  }
  sync(people: Person[]) {
    this.people = people;
    if (!this.frame) this.publish();
  }
  clear() {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.positions.clear();
    this.people = [];
    this.snapshot = [];
  }
  private publish = () => {
    this.frame = 0;
    const now = Date.now();
    for (const [id, p] of this.positions) if (now - p.seen >= 5000) this.positions.delete(id);
    const next = this.people.map((person) => {
      const p = this.positions.get(person.id);
      return p ? { ...person, x: p.x, y: p.y } : person;
    });
    if (
      this.snapshot.length === next.length &&
      this.snapshot.every((p, i) => {
        const n = next[i];
        return p.id === n.id && p.x === n.x && p.y === n.y && p.name === n.name && p.color === n.color;
      })
    )
      return;
    this.snapshot = next;
    for (const fn of this.listeners) fn();
  };
}
