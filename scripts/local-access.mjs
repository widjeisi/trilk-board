// Keep existing credentials when updating a local board.
import { randomBytes, pbkdf2Sync } from "node:crypto";
import { writeFile } from "node:fs/promises";

const file = new URL("../.dev.vars", import.meta.url);
export async function createLocalAccess() {
  const password = randomBytes(16).toString("base64url");
  const salt = randomBytes(16);
  const digest = pbkdf2Sync(password, salt, 100000, 32, "sha256");
  const hash = ["v1", "100000", salt.toString("hex"), digest.toString("hex")].join(":");
  try {
    await writeFile(
      file,
      "BOARD_PASSWORD_HASH=" + hash + "\nBOARD_SESSION_SECRET=" + randomBytes(32).toString("hex") + "\n",
      { flag: "wx", mode: 0o600 },
    );
    return password;
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    return null;
  }
}

export function showPassword(password) {
  console.log("Сохраните пароль локальной доски. Он показывается один раз.");
  console.log(password);
}
