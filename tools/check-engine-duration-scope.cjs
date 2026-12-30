const { execFileSync } = require("node:child_process");
execFileSync(process.execPath, [
  "--test", "--test-name-pattern=duration on two summaries|effect on existing item|party effect recipients|two towns|member rest|explicitly temporary",
  "test/audit.test.mjs", "test/scope.test.mjs"
], { stdio: "inherit" });
