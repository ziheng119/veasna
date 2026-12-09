require("../backend/scripts/clinicGuard");
process.argv = [
  process.argv[0],
  require.resolve("next/dist/bin/next"),
  "start",
  "-H",
  "::",
  "-p",
  "3001",
];
require("next/dist/bin/next");
