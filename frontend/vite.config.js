import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

// The dev server forwards /n8n/* to your n8n, so the browser never needs CORS permission.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const target = env.N8N_URL || "http://localhost:5678";
  return {
    plugins: [react()],
    server: { port: 5173, proxy: { "/n8n": { target, changeOrigin: true, rewrite: (p) => p.replace(/^\/n8n/, "") } } },
  };
});
