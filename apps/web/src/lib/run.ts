/**
 * The one run of something that counts, such as a fetch: starting another, or stopping it,
 * aborts it, and its answer, should it come anyway, is dropped.
 */
export class LatestRun {
  private controller: AbortController | null = null;

  /** Starts a run, stopping the one before; its signal aborts when it's stopped or replaced. */
  start(): AbortSignal {
    this.controller?.abort();
    this.controller = new AbortController();
    return this.controller.signal;
  }

  /** Stops the run under way, if there is one. */
  stop(): void {
    this.controller?.abort();
    this.controller = null;
  }

  /** Ends the run `signal` belongs to, if it's the one that counts: whether its answer counts. */
  finish(signal: AbortSignal): boolean {
    if (this.controller?.signal !== signal) return false;
    this.controller = null;
    return true;
  }
}
