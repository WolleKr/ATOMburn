import { performance } from "node:perf_hooks";
import { setTimeout as delay } from "node:timers/promises";
import type { CameraPreviewUpdate } from "../shared/contracts.js";
import { fetchMjpegFrame, readMjpegStream, type CameraProfile } from "./camera-client.js";

const snapshotIntervalMs = 1_000;
const streamRetryMs = 15_000;

export async function watchCameraPreview(profile: CameraProfile, signal: AbortSignal, update: (result: CameraPreviewUpdate) => void): Promise<void> {
  let streaming = false;
  const publishFrame = (mode: "stream" | "snapshot", bytes: Uint8Array) => {
    if (!signal.aborted) {
      update({ status: mode, dataUrl: `data:image/jpeg;base64,${Buffer.from(bytes).toString("base64")}` });
    }
  };

  const stream = async () => {
    while (!signal.aborted) {
      try {
        await readMjpegStream(profile, signal, frame => {
          streaming = true;
          publishFrame("stream", frame);
        });
      } catch {
        // The snapshot loop takes over whenever the stream ends or stalls.
      } finally {
        streaming = false;
      }
      if (!signal.aborted) await delay(streamRetryMs, undefined, { signal });
    }
  };

  const snapshots = async () => {
    while (!signal.aborted) {
      const started = performance.now();
      if (!streaming) {
        try {
          const frame = await fetchMjpegFrame(profile, AbortSignal.any([signal, AbortSignal.timeout(snapshotIntervalMs)]));
          if (!streaming) publishFrame("snapshot", frame.bytes);
        } catch {
          if (!signal.aborted && !streaming) update({ status: "offline" });
        }
      }
      if (!signal.aborted) await delay(Math.max(0, snapshotIntervalMs - (performance.now() - started)), undefined, { signal });
    }
  };

  try {
    await Promise.all([stream(), snapshots()]);
  } catch (error) {
    if (!signal.aborted) throw error;
  }
}
