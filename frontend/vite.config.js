import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The website calls "/api/..." and Vite passes those calls to the backend.
// If you change the backend port, change it here too.
const backendTarget = process.env.BACKEND_URL || "http://127.0.0.1:5000";
// xfwd tells the backend the visitor's real address, for the limit on wrong passwords.
const backend = { "/api": { target: backendTarget, changeOrigin: true, xfwd: true } };

// Other addresses are refused. This one is for "cloudflared tunnel --url http://localhost:5173".
const allowedHosts = [".trycloudflare.com"];

export default defineConfig({
  plugins: [react()],
  server: { host: true, allowedHosts, port: Number(process.env.VITE_PORT) || 5173, proxy: backend },
  preview: { host: true, allowedHosts, port: Number(process.env.VITE_PREVIEW_PORT) || 4173, proxy: backend },
});
