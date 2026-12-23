import react from "@vitejs/plugin-react";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const here = fileURLToPath(new URL(".", import.meta.url)), project = fileURLToPath(new URL("..", import.meta.url));
const modules = project + "node_modules", packages = fs.existsSync(modules) ? [modules, fs.realpathSync(modules)] : [];
// The server (server/http/site.mjs) serves these pages, and everything else, from one address.
export default defineConfig({
  root: here,
  base: "/",
  plugins: [react()],
  // The server puts a fresh number here on every page, so only this app's own scripts run.
  html: { cspNonce: "PAGE_NONCE" },
  server: {
    // While the pages are worked on, only their source and the packages they use are handed out: never the data folder, the
    // .env file or anything else in the project. server/http/site.mjs adds the data folder, wherever ASTER_DATA puts it.
    fs: {
      strict: true,
      allow: [here, project + "shared", ...packages],
      deny: [".env", ".env.*", "*.{crt,pem,key,p12,pfx,cer,der}", ".npmrc", "**/.git/**", "**/.aster/**", "launch"],
    },
    // Only this app's own pages, on its own address, ask for these files.
    cors: false,
  },
  build: { outDir: project + "dist", emptyOutDir: true, sourcemap: false, assetsInlineLimit: 0 },
});
