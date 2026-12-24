import { globalIgnores } from "eslint/config";
import next from "eslint-config-next/core-web-vitals";
import typescript from "eslint-config-next/typescript";

const rules = [
  globalIgnores(["dist/**", ".wrangler/**", ".vinext/**", ".trilk/**", "coverage/**", "test-results/**"]),
  ...next,
  ...typescript,
];

export default rules;
