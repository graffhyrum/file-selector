import { defineConfig } from "oxlint";
import { ruleValidatorConfig } from "@graffhyrum/rule-validator/lint/config.mjs";

export default defineConfig({
  extends: [ruleValidatorConfig],
  plugins: ["typescript"],
  rules: {},
});
