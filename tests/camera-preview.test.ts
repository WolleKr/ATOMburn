import { once } from "node:events";
import { createServer, type RequestListener } from "node:http";
import { expect, test, vi } from "vitest";
import { watchCameraPreview } from "../apps/desktop/src/connectivity/camera-preview.js";
import type { CameraPreviewUpdate } from "../apps/desktop/src/shared/contracts.js";

const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);

async function withCamera(
  respond: RequestListener,
  assert: (updates: CameraPreviewUpdate[]) => Promise<void>
): Promise<void> {
  const server = createServer(respond).listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing test camera address.");

  const stop = new AbortController();
  const updates: CameraPreviewUpdate[] = [];
  const watching = watchCameraPreview({ host: address.address, port: address.port }, stop.signal, update => updates.push(update));
  try {
    await assert(updates);
  } finally {
    stop.abort();
    server.closeAllConnections();
    await Promise.all([watching, new Promise<void>(resolve => server.close(() => resolve()))]);
  }
}

test("delivers multiple live frames over one MJPEG request and falls back when it closes", async () => {
  let streamRequests = 0;
  const multipartPayload = Buffer.concat([jpeg, Buffer.alloc(16, 0x7f)]);
  await withCamera((request, response) => {
    if (request.url === "/ipcam/mjpeg.cgi") {
      streamRequests++;
      response.writeHead(200, { "Content-Type": "multipart/x-mixed-replace; boundary=frame" });
      const send = () => {
        response.write(`--frame\r\nContent-Type: image/jpeg\r\nContent-Length: ${multipartPayload.length}\r\n\r\n`);
        response.write(multipartPayload);
        response.write("\r\n");
      };
      send();
      const next = setTimeout(() => { send(); response.end(); }, 150);
      response.on("close", () => clearTimeout(next));
    } else {
      response.writeHead(200, { "Content-Type": "image/jpeg" }).end(jpeg);
    }
  }, async updates => {
    await vi.waitFor(() => {
      const firstLive = updates.findIndex(update => update.status === "stream");
      expect(firstLive).toBeGreaterThanOrEqual(0);
      const dataUrl = `data:image/jpeg;base64,${jpeg.toString("base64")}`;
      expect(updates.slice(firstLive)).toEqual([
        { status: "stream", dataUrl }, { status: "stream", dataUrl }, { status: "snapshot", dataUrl }
      ]);
      expect(streamRequests).toBe(1);
    }, { timeout: 1_800 });
  });
});

test("retries snapshots about once per second and recovers after an offline response", async () => {
  const requests: number[] = [];
  await withCamera((request, response) => {
    if (request.url === "/ipcam/mjpeg.cgi") {
      response.writeHead(404).end();
    } else {
      requests.push(performance.now());
      if (requests.length === 1) response.writeHead(503).end();
      else response.writeHead(200, { "Content-Type": "image/jpeg" }).end(jpeg);
    }
  }, async updates => {
    await vi.waitFor(() => {
      expect(updates.map(update => update.status)).toEqual(["offline", "snapshot"]);
    }, { timeout: 1_800 });
    expect(requests[1]! - requests[0]!).toBeGreaterThan(800);
    expect(requests[1]! - requests[0]!).toBeLessThan(1_500);
  });
});
