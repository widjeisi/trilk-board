// These metrics are shared by HTML, selection and PNG. They depend only on
// typography, including the two sizes used for the welcome heading and caption.
export const boardFont = 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';

export function boardTextFont(size: number, weight: number, italic?: boolean) {
  return (italic ? "italic " : "") + weight + " " + size + "px " + boardFont;
}

export function textStyle(size: number, bold?: boolean, italic?: boolean) {
  const fontWeight = bold ? 750 : 400;
  const lineHeight = size * (size === 50 ? 1.12 : 1.27);
  const spacing = size === 50 ? -1.8 : size === 11 ? 1.7 : -0.025 * size;
  return {
    font: boardTextFont(size, fontWeight, italic),
    fontWeight,
    letterSpacing: spacing + "px",
    lineHeight,
  };
}
