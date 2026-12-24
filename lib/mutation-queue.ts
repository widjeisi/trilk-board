/** Independent objects save concurrently. Edits of one object retain order; clear is a global fence. */
export class MutationQueue {
  private lanes = new Map<string, Promise<void>>();
  private active = new Set<Promise<void>>();
  private fence = Promise.resolve();
  private running = 0;
  private waiting: (() => void)[] = [];
  constructor(privateLimit = 4) {
    if (!Number.isSafeInteger(privateLimit) || privateLimit < 1)
      throw new RangeError("Некорректное число параллельных записей");
    this.limit = privateLimit;
  }
  private limit: number;
  private async permit() {
    if (this.running < this.limit) {
      this.running++;
      return;
    }
    await new Promise<void>((resolve) => this.waiting.push(resolve));
  }
  private release() {
    const next = this.waiting.shift();
    if (next) next();
    else this.running--;
  }
  submit(key: string, run: () => Promise<void>, barrier = false) {
    const dependencies = barrier ? [...this.active] : [this.fence, this.lanes.get(key) || Promise.resolve()];
    const task = Promise.all(dependencies).then(async () => {
      await this.permit();
      try {
        await run();
      } finally {
        this.release();
      }
    });
    const safe = task.catch(() => {});
    this.active.add(safe);
    this.lanes.set(key, safe);
    if (barrier) this.fence = safe;
    const cleanup = () => {
      this.active.delete(safe);
      if (this.lanes.get(key) === safe) this.lanes.delete(key);
    };
    void safe.then(cleanup);
    return task;
  }
  idle() {
    return Promise.all([...this.active]);
  }
}
