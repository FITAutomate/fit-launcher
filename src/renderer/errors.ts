/** An error from the main process as the page shows it, without Electron's IPC wrapper. */
export function plainError(e: unknown) {
  return String(e).replace(
    /^Error: Error invoking remote method '[^']*': (?:Error: )?/,
    "",
  );
}
