/** Room above the box for the close button (h-9 at -top-12). */
export const CLOSE_BUTTON_SPACE = 48;

/** The width WCAG 1.4.10 (Reflow) is measured at. The box is never narrower. */
export const MIN_BOX_WIDTH = 320;

const ASPECT_RATIO = 10 / 16;
/** Margin around the box on small screens. */
const COMPACT_PADDING = 10;

/**
 * The modal box for a window of the given size.
 *
 * Normally a 10:16 (portrait) box that fits the window, with less margin on
 * small screens. The box is centred, so keeping CLOSE_BUTTON_SPACE above and
 * below it keeps the close button on screen in short windows.
 *
 * In a short, wide window (a phone in landscape) the height limits that box
 * and the ratio would squeeze it to ~150-180 px: text clipped, content
 * scrolling both ways (WCAG 1.4.10 Reflow). When the ratio box would be
 * narrower than MIN_BOX_WIDTH in a landscape window, the ratio is dropped and
 * the box takes all the room the window leaves (compact margin,
 * CLOSE_BUTTON_SPACE above and below). Portrait phones, even narrow ones,
 * tablets and desktops keep their ratio box.
 */
export function fitDimensions(windowWidth: number, windowHeight: number) {
  const isMobile = windowWidth < 768;
  const padding = isMobile ? COMPACT_PADDING : 80;
  const maxWidth = windowWidth - padding * 2;
  const maxHeight = windowHeight - Math.max(padding, CLOSE_BUTTON_SPACE) * 2;

  let width = maxWidth;
  let height = width / ASPECT_RATIO;

  if (height > maxHeight) {
    height = maxHeight;
    width = height * ASPECT_RATIO;
  }

  // Only landscape windows: a narrow portrait phone (e.g. 320x640) keeps
  // its ratio box even when it is a little under MIN_BOX_WIDTH.
  if (width < MIN_BOX_WIDTH && windowWidth > windowHeight) {
    return {
      width: Math.max(windowWidth - COMPACT_PADDING * 2, 0),
      height: Math.max(windowHeight - CLOSE_BUTTON_SPACE * 2, 0),
    };
  }

  return { width, height };
}
