/**
 * An error as the page shows it: without Electron's IPC wrapper and without
 * the leading "Error: " type prefix, whether the main process or the page
 * itself threw it. Only one prefix goes, so a message's own text stays whole.
 */
export function plainError(e: unknown) {
  return String(e).replace(
    /^Error: (?:Error invoking remote method '[^']*': (?:Error: )?)?/,
    "",
  );
}
