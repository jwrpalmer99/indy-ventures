const { execFileSync } = require("node:child_process");
execFileSync(process.execPath, [
  "--test", "--test-name-pattern=duration on two summaries|effect on existing item|party effect recipients",
  "test/audit.test.mjs"
], { stdio: "inherit" });
