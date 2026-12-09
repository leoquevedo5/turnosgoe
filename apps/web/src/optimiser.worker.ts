/// <reference lib="webworker" />
import { optimiseStints, type Proposal, type StintOptimiserOptions } from "@rotation/engine";

export interface WorkerRequest {
  proposal: Proposal;
  to: string;
  opts: Omit<StintOptimiserOptions, "onProgress" | "shouldStop">;
}
export type WorkerMessage =
  | { type: "progress"; iteration: number; best: number; current: number; total: number }
  | { type: "done"; result: ReturnType<typeof optimiseStints> }
  | { type: "error"; message: string };

self.onmessage = (e: MessageEvent<WorkerRequest>) => {
  const { proposal, to, opts } = e.data;
  try {
    const total = opts.iterations ?? 5000;
    const result = optimiseStints(proposal, to, {
      ...opts,
      onProgress: (p) => (self as unknown as Worker).postMessage({ type: "progress", total, iteration: p.iteration, best: p.best, current: p.current } satisfies WorkerMessage),
    });
    (self as unknown as Worker).postMessage({ type: "done", result } satisfies WorkerMessage);
  } catch (err) {
    (self as unknown as Worker).postMessage({ type: "error", message: (err as Error).message } satisfies WorkerMessage);
  }
};
