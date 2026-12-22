/** Shares background refreshes, retaining one trailing refresh after a change. */
export class RefreshTask {
  private running?: Promise<void>;
  private pending = false;

  constructor(private readonly refresh: () => Promise<void>) {}

  run(afterChange = false): Promise<void> {
    if (this.running) {
      if (afterChange) this.pending = true;
      return this.running;
    }
    this.running = Promise.resolve()
      .then(async () => {
        let failed = false;
        let error: unknown;
        do {
          this.pending = false;
          try {
            await this.refresh();
            failed = false;
          } catch (e) {
            failed = true;
            error = e;
          }
        } while (this.pending);
        if (failed) throw error;
      })
      .finally(() => {
        this.running = undefined;
        if (this.pending) return this.run();
      });
    return this.running;
  }
}
