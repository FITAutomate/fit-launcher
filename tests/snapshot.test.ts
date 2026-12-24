import { test, expect } from "vitest";
import path from "node:path";
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { windowsHelper, powershell } from "../src/main/windows";
import type { Listener } from "../src/shared/schema";

// Runs the real scan, so it needs Windows. It compares the row for a listener
// this test opens with what WMI's Win32_Process says about the same process:
// the scan no longer asks WMI, but its name, command and created must stay the
// values WMI gave.
test.skipIf(process.platform !== "win32")(
  "the scan gives a listener's owner its name, command line and create time",
  async () => {
    const child = spawn(
      process.execPath,
      [
        "-e",
        "require('net').createServer().listen(0,'127.0.0.1',function(){process.stdout.write(String(this.address().port))});setInterval(()=>{},1000);",
        "fixture-scan",
      ],
      { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] },
    );
    try {
      const port = await new Promise<number>((resolve, reject) => {
        child.stdout!.once("data", (data) => resolve(Number(String(data))));
        child.once("error", reject);
        child.once("exit", (code) => reject(Error("Listener exited " + code)));
      });
      const rows = await windowsHelper<Listener[]>(
        path.resolve("resources"),
        "snapshot.ps1",
      );
      const row = rows.find((x) => x.port === port)!;
      expect(row).toBeDefined();
      const { stdout } = await promisify(execFile)(powershell(), [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        `$p=Get-CimInstance Win32_Process -Filter "ProcessId=${child.pid}";ConvertTo-Json -Compress @{command=[string]$p.CommandLine;created=$p.CreationDate.ToUniversalTime().ToString('o')}`,
      ]);
      const wmi = JSON.parse(stdout) as { command: string; created: string };
      expect(row).toMatchObject({
        pid: child.pid,
        name: "node",
        address: "127.0.0.1",
        protected: false,
        command: wmi.command,
        created: wmi.created,
      });
      expect(row.command).toContain("fixture-scan");
      expect(row.created).toMatch(/\d{6}0Z$/);
      expect(Object.keys(row)).toEqual([
        "port",
        "address",
        "pid",
        "name",
        "command",
        "created",
        "service",
        "protected",
      ]);
    } finally {
      child.kill();
    }
  },
  60000,
);
