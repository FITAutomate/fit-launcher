import { execFile } from "node:child_process";
import path from "node:path";
export const powershell = () =>
  path.join(
    process.env.SystemRoot || "C:\\Windows",
    "System32",
    "WindowsPowerShell",
    "v1.0",
    "powershell.exe",
  );
/** How long any Windows helper may run before it is stopped. */
export const HELPER_TIMEOUT_MS = 30000;
export function windowsHelper<T>(
  resources: string,
  name: string,
  args: string[] = [],
): Promise<T> {
  return new Promise((resolve, reject) => {
    execFile(
      powershell(),
      [
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        path.join(resources, "windows", name),
        ...args,
      ],
      {
        windowsHide: true,
        timeout: HELPER_TIMEOUT_MS,
        maxBuffer: 12 * 1024 * 1024,
        encoding: "utf8",
      },
      (error, out, err) => {
        if (error) {
          reject(
            error.killed
              ? Object.assign(
                  Error(
                    `${name} took longer than ${HELPER_TIMEOUT_MS / 1000} seconds and was stopped.`,
                  ),
                  { timedOut: true },
                )
              : Error(err || error.message),
          );
          return;
        }
        try {
          resolve(JSON.parse(out.replace(/^\uFEFF/, "")));
        } catch {
          reject(
            Error("Windows helper returned invalid data: " + out.slice(0, 250)),
          );
        }
      },
    );
  });
}
