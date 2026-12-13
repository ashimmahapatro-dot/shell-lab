import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
    react(),
    // Offline support: the service worker saves every built file on the first
    // online visit, so the lab opens and runs later with no internet.
    VitePWA({
      registerType: "autoUpdate",
      // The glob below already caches every icon, so don't list them twice.
      includeManifestIcons: false,
      manifest: {
        name: "Shell Lab",
        short_name: "Shell Lab",
        description: "Practise RHEL Linux commands in a sandbox. Works offline.",
        start_url: "/shell-lab/",
        scope: "/shell-lab/",
        display: "standalone",
        orientation: "any",
        background_color: "#1f231f",
        theme_color: "#1f231f",
        icons: [
          { src: "pwa-192x192.png", sizes: "192x192", type: "image/png" },
          { src: "pwa-512x512.png", sizes: "512x512", type: "image/png" },
          { src: "maskable-512x512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: {
        // The plugin adds manifest.webmanifest itself.
        globPatterns: ["**/*.{js,css,html,png,svg,ico}"],
        navigateFallback: "/shell-lab/index.html",
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  base: "/shell-lab/",
});
