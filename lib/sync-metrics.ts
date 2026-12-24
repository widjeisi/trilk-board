// Local, opt-in diagnostic events. No board content, user names or network reporting.
type Stage =
  | "queued"
  | "send"
  | "retry"
  | "accepted"
  | "rejected"
  | "preview"
  | "applied"
  | "frame"
  | "connection";
type Fields = {
  revision?: number;
  bytes?: number;
  peers?: number;
  dropped?: number;
  attempt?: number;
  transport?: "ws" | "http" | "rtc";
};
export const syncMetricsEnabled =
  typeof location !== "undefined" && new URLSearchParams(location.search).get("syncMetrics") === "1";

export function measureSync(stage: Stage, operationId: string | undefined, details: Fields = {}) {
  if (!syncMetricsEnabled) return;
  window.dispatchEvent(
    new CustomEvent("trilk:sync", {
      detail: { stage, operationId, time: performance.timeOrigin + performance.now(), ...details },
    }),
  );
}

export function measureFrame(operationId: string | undefined, revision: number) {
  if (!syncMetricsEnabled) return;
  measureSync("applied", operationId, { revision });
  requestAnimationFrame(() => measureSync("frame", operationId, { revision }));
}
