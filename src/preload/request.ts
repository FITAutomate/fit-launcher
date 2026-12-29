// Electron puts this in front of an error from the main process.
const wrapper = /^Error invoking remote method '[^']*': (?:Error: )?/;

/**
 * The one path every bridge operation takes. A failed operation rejects with
 * the main process's message as plain text, without Electron's wrapper. It
 * rejects with a string on purpose: an Error that crosses contextBridge still
 * reads "Error: …" under `String(e)`, a string reads as itself, so `String(e)`
 * and `${e}` at any catch site are the words a person reads.
 */
export function plainRequest(
  invoke: (op: string, ...args: unknown[]) => Promise<any>,
) {
  return (op: string, ...args: unknown[]): Promise<any> =>
    invoke(op, ...args).catch((e: unknown) => {
      throw String(e instanceof Error ? e.message : e).replace(wrapper, "");
    });
}
