/**
 * The sizes of the Launch board and the frame around it. The main process
 * builds the smallest window from them and the renderer lays the board out
 * with them, so both read the same numbers.
 */

export const CARD_WIDTH = 320;
export const GAP = 20;
export const PADDING = 20;
// A multiple of GAP, so every card and header stays on the 20px grid.
export const HEADER_STEP = 60;

/** How many card columns a board `width` px wide holds; at least one. */
export function columnsFor(width: number) {
  return Math.max(
    1,
    Math.floor((width - PADDING * 2 + GAP) / (CARD_WIDTH + GAP)),
  );
}

/**
 * A closed short card: the title row and the five buttons. A multiple of GAP,
 * so a board of short cards stays on the 20px grid.
 */
export const SHORT_CARD_HEIGHT = 120;

/**
 * The outer heights of the frame's bands. App writes them into CSS variables
 * (--header-row, --icon-bar, --board-head, --footer), and styles.css reads
 * them. The board head and the footer include their 1px border.
 */
export const FRAME = { headerRow: 44, iconBar: 36, boardHead: 34, footer: 24 };

/** Room at the bottom of the board for React Flow's zoom buttons. */
const CONTROLS_ROOM = 100;

/**
 * The smallest window, as a content size: the header, one group header and
 * two short cards in one column, with the zoom buttons below them.
 *
 * The width is set by the icon bar, not by a card: each icon keeps the width
 * of its word while the word is hidden, and the bar keeps room for a pin at
 * its end. tests/app-frame.spec.ts checks at this width that the open icon
 * bar fits and nothing in the header is cut off. It must stay at one column:
 * at least CARD_WIDTH + 2 * PADDING and below 2 * CARD_WIDTH + GAP + 2 *
 * PADDING.
 */
export const MIN_WINDOW = {
  width: 560,
  height:
    FRAME.headerRow +
    FRAME.iconBar +
    1 + // the header's bottom border
    FRAME.boardHead +
    PADDING +
    HEADER_STEP +
    SHORT_CARD_HEIGHT +
    GAP +
    SHORT_CARD_HEIGHT +
    CONTROLS_ROOM +
    FRAME.footer,
};
