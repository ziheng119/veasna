process.env.NODE_ENV = "production";
require("../config/env").loadEnv({ mode: "production" });
try {
  require("../recovery/store").assertCanServe();
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
