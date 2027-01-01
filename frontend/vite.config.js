import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The website calls "/api/..." and Vite passes those calls to the backend.
// If you change the backend port, change it here too.
const backendTarget = process.env.BACKEND_URL || "http://127.0.0.1:5000";
// xfwd tells the backend the visitor's real address, for the limit on wrong passwords.
const backend = { "/api": { target: backendTarget, changeOrigin: true, xfwd: true } };

// Other addresses are refused. This one is for "cloudflared tunnel --url http://localhost:5173".
const allowedHosts = [".trycloudflare.com"];

// On Netlify there is no Vite server, so Netlify itself passes "/api/..." to the backend.
// Every other address is a page of the website.
function netlifyRedirects() {
  return {
    name: "netlify-redirects",
    apply: "build",
    generateBundle() {
      const address = process.env.BACKEND_URL;
      if (!address) {
        if (process.env.NETLIFY) this.error("Set BACKEND_URL in Netlify to the https address of the backend.");
        return; // a build on your own computer does not need it
      }
      if (!URL.canParse(address) || new URL(address).protocol !== "https:") this.error("BACKEND_URL must be an https address.");
      const source = `/api/*  ${new URL(address).origin}/api/:splat  200!\n/*  /index.html  200\n`;
      this.emitFile({ type: "asset", fileName: "_redirects", source });
    },
  };
}

export default defineConfig({
  plugins: [react(), netlifyRedirects()],
  server: { host: true, allowedHosts, port: Number(process.env.VITE_PORT) || 5173, proxy: backend },
  preview: { host: true, allowedHosts, port: Number(process.env.VITE_PREVIEW_PORT) || 4173, proxy: backend },
});
