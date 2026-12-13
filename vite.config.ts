import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      "/api": "http://localhost:3001",
      "/supplierA": "http://localhost:3001",
      "/supplierB": "http://localhost:3001"
    }
  }
});
