/**
 * Any caught value as the page shows it. A bridge operation already rejects
 * with plain text (see `src/preload/request.ts`), which passes through as it
 * is. An Error the page throws itself loses its "Error: " type prefix, and
 * only that one prefix, so a message's own text stays whole.
 */
export function plainError(e: unknown) {
  return e instanceof Error ? String(e).replace(/^Error: /, "") : String(e);
}
