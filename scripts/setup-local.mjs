import { createLocalAccess, showPassword } from "./local-access.mjs";

const password = await createLocalAccess();
if (password) showPassword(password);
else console.log("Файл .dev.vars уже существует. Текущие данные доступа сохранены.");
