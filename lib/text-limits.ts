// Count Unicode code points, just as bufferUnits does, including outside the BMP.
export const TITLE_LIMIT = 80;
export const TEXT_LIMIT = 3000;

export function firstCharacters(text: string, limit: number) {
  if (text.length <= limit) return text;
  let end = 0;
  for (const character of text) {
    if (limit-- <= 0) break;
    end += character.length;
  }
  return text.slice(0, end);
}
