/** @type {import('next').NextConfig} */
const nextConfig = {
  // OneDrive marks parts of the default .next output as read-only reparse points.
  // Keep generated build artifacts in a normal workspace directory instead.
  distDir: process.env.FOUNDLY_DIST_DIR || ".foundly-build",
  poweredByHeader: false,
  serverExternalPackages: ["sharp", "node-tectonic", "pdfjs-dist", "@napi-rs/canvas", "@vladmandic/human", "@tensorflow/tfjs-core", "@tensorflow/tfjs-converter", "@tensorflow/tfjs-backend-wasm"],
  outputFileTracingIncludes: {
    "/api/admin/audit-report": ["node_modules/node-tectonic-*/**/*"],
    "/api/admin/audit-report/local": ["node_modules/node-tectonic-*/**/*"],
  },
};

export default nextConfig;
