import { firstCharacters } from "./text-limits.ts";
export const DEFAULT_PARTICIPANT_NAME = "Пользователь";
export const PARTICIPANT_NAME_LIMIT = 28;

export function participantName(value: unknown) {
  if (typeof value !== "string") return DEFAULT_PARTICIPANT_NAME;
  return firstCharacters(value.trim(), PARTICIPANT_NAME_LIMIT).trimEnd() || DEFAULT_PARTICIPANT_NAME;
}
