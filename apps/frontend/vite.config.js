import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";

// In local dev (npm run dev), proxy the API and WebSocket traffic to a chat-api on :3000.
// Start chat-api with APP_URL=http://localhost:5173 so it accepts requests from this address.
export default defineConfig({
  plugins: [vue()],
  server: {
    proxy: {
      "/socket.io": { target: "http://localhost:3000", ws: true },
      "/api": { target: "http://localhost:3000" },
    },
  },
});
