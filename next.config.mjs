import { fileURLToPath } from "node:url";
import path from "node:path";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Pin the workspace root to this project: a stray lockfile in a parent
  // directory (e.g. C:\Users\<you>\package-lock.json) otherwise makes Next
  // infer the wrong root and warn on every build/dev start.
  outputFileTracingRoot: __dirname,
  // Self-contained build (server + only the deps it needs) for the Docker image.
  output: "standalone",
  // node-zklib talks to hardware over raw TCP/UDP (net/dgram/fs) - keep it a
  // plain runtime require() instead of letting webpack try to bundle it, or
  // the build fails wherever it's reachable from an edge-candidate entry
  // point like instrumentation.ts ("Module not found: Can't resolve 'net'").
  // Uploads pass through the middleware, which by default keeps only the first 10 MB of a body: a photo up to 30 MB is
  // accepted and made smaller (src/lib/photo-shrink.ts), so the limit is a little above that.
  experimental: { middlewareClientMaxBodySize: "32mb" },
  serverExternalPackages: ["node-zklib", "pdfkit"],
  // the answer-export route reads the Cairo font files at run time; tracing does not see a path built with process.cwd()
  outputFileTracingIncludes: { "/api/assistant/export": ["./assets/fonts/**"], "/api/assistant/tool": ["./assets/fonts/**", "./node_modules/@hyzyla/pdfium/package.json", "./node_modules/@hyzyla/pdfium/dist/index.cjs", "./node_modules/@hyzyla/pdfium/dist/pdfium.wasm"] },
};

export default nextConfig;
