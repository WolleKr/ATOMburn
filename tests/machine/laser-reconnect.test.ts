import { createServer, type Socket } from "node:net";
import { expect, it } from "vitest";
import { LaserCamTcpTransport } from "../../apps/desktop/src/connectivity/tcp-transport.js";
import { MachineController } from "../../apps/desktop/src/machine/machine-controller.js";

it("closes a failed LaserCam socket before synchronizing on a new one", async () => {
  const sockets = new Set<Socket>();
  const commands: string[][] = [];
  let currentSocket!: Socket;
  const server = createServer({ allowHalfOpen: true }, socket => {
    currentSocket = socket;
    sockets.add(socket);
    socket.once("close", () => sockets.delete(socket));
    const received: string[] = [];
    commands.push(received);
    socket.write(Buffer.from([0x80]));
    socket.setEncoding("utf8");
    let pending = "";
    socket.on("data", data => {
      pending += data;
      const lines = pending.split("\n");
      pending = lines.pop() ?? "";
      for (const line of lines) {
        received.push(line);
        if (line === "?") socket.write("<Idle|WPos:1,1,0|FS:0,0>\r\nok\r\n");
      }
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });

  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing test server address.");
  const transport = new LaserCamTcpTransport({ host: "127.0.0.1", port: address.port });
  const controller = new MachineController(transport, true);
  try {
    await expect(controller.connect()).resolves.toMatchObject({ connected: true, state: "Idle" });
    const oldSocket = currentSocket;
    oldSocket.write(Buffer.from([0x80]));
    await expect.poll(() => controller.snapshot().fault).toMatch(/non-UTF-8/);
    const closing = transport.disconnect();
    expect(transport.disconnect()).toBe(closing);
    await controller.disconnect();
    expect(transport.state).toBe("disconnected");

    await expect(controller.connect()).resolves.toMatchObject({ connected: true, state: "Idle" });
    expect(currentSocket).not.toBe(oldSocket);
    expect(controller.snapshot().fault).toBeUndefined();
    expect(commands).toEqual([["?"], ["?"]]);
  } finally {
    for (const socket of sockets) socket.destroy();
    await controller.disconnect();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});
