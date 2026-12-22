import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Native / WASM packages must stay outside the server bundle.
  serverExternalPackages: ["@electric-sql/pglite", "@node-rs/argon2", "pg"],
};

export default nextConfig;
