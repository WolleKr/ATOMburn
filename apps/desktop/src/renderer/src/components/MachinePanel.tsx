import { useEffect, useState } from "react";
import type { MachineSnapshot } from "../../../machine/machine-controller";
import type { DiagnosticTarget, LocalDeviceProfile, SerialPortSummary } from "../../../shared/contracts";
import { getBridge } from "../platform";
import type { Translator } from "../i18n";

export function MachinePanel({ machine, waitForStartup, onSnapshot, onClose, t }: {
  machine: MachineSnapshot;
  waitForStartup: () => Promise<MachineSnapshot> | undefined;
  onSnapshot: (snapshot: MachineSnapshot) => void;
  onClose: () => void;
  t: Translator;
}) {
  const [profile, setProfile] = useState<LocalDeviceProfile>();
  const [ports, setPorts] = useState<SerialPortSummary[]>([]);
  const [connection, setConnection] = useState<"tcp" | "serial">("tcp");
  const [serialPath, setSerialPath] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const active = Boolean(machine.projectAction || ["Run", "Jog", "Hold", "Home"].includes(machine.state));

  useEffect(() => {
    let current = true;
    const bridge = getBridge();
    void Promise.all([bridge.getDeviceProfile(), bridge.listSerialPorts().catch(() => [])]).then(([stored, availablePorts]) => {
      if (!current) return;
      setProfile(stored);
      setPorts(availablePorts);
      setSerialPath(stored.serialPath || availablePorts[0]?.path || "");
    }).catch((failure: unknown) => { if (current) setError(String(failure)); });
    return () => { current = false; };
  }, []);

  const changeConnection = async () => {
    const bridge = getBridge();
    if (!profile || busy) return;
    setBusy(true);
    setError("");
    try {
      if (machine.connected) {
        await bridge.disconnectMachine();
        onSnapshot(await bridge.getMachineSnapshot());
      } else {
        const starting = await waitForStartup()?.catch(() => undefined);
        if (connection === "tcp" && starting?.connected) {
          onSnapshot(starting);
          onClose();
          return;
        }
        const target: DiagnosticTarget = connection === "tcp"
          ? { kind: "tcp", host: profile.host, port: profile.tcpPort }
          : { kind: "serial", path: serialPath };
        const snapshot = await bridge.connectMachine(target, {
          physicallyPresent: true,
          workAreaClear: true,
          emergencyStopReady: true,
          otherControllersClosed: true,
          motionApproved: true
        });
        onSnapshot(snapshot);
        onClose();
      }
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : String(failure);
      setError(message.replace(/^Error invoking remote method 'machine:(?:connect|disconnect)': Error: /, ""));
    } finally { setBusy(false); }
  };

  const connectionError = error || (!machine.connected && !busy ? machine.fault : undefined);

  return <div className="dialog-backdrop" role="presentation">
    <section className="machine-dialog" role="dialog" aria-modal="true" aria-labelledby="machine-title">
      <header><h2 id="machine-title">{t.laserConnection}</h2><button type="button" disabled={busy} onClick={onClose}>{t.close}</button></header>
      <p role="status">{machine.connected ? machine.state : t.laserOffline}</p>
      {!machine.connected && <fieldset disabled={busy}>
        <legend>{t.device}</legend>
        <label><input type="radio" name="machine-connection" checked={connection === "tcp"} onChange={() => setConnection("tcp")}/>LaserCam TCP {profile && <span>· {profile.host}:{profile.tcpPort}</span>}</label>
        <label><input type="radio" name="machine-connection" checked={connection === "serial"} onChange={() => setConnection("serial")}/>{t.usbFallback}</label>
        {connection === "serial" && <label>COM <select value={serialPath} onChange={event => setSerialPath(event.target.value)}><option value="">—</option>{ports.map(port => <option key={port.path} value={port.path}>{port.path}</option>)}</select></label>}
      </fieldset>}
      {connectionError && <p role="alert">{connectionError}</p>}
      <div className="dialog-actions">
        <button type="button" disabled={busy || active || !profile || (!machine.connected && (connection === "serial" && !serialPath))} onClick={() => void changeConnection()}>
          {machine.connected ? t.disconnectLaser : t.connectLaser}
        </button>
      </div>
    </section>
  </div>;
}
