import type { MetadataRoute } from "next";

/**
 * Web app manifest (UX-, NFR-): lets staff add the ERP to a phone's home screen, where it opens full
 * screen with the belt icon. Icons are drawn by scripts/make-app-icons.mjs.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Red Belt Academy ERP",
    short_name: "Red Belt",
    description: "Staff workspace for every Red Belt Academy branch.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#18203a",
    theme_color: "#18203a",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Timetable", url: "/timetable" },
      { name: "Offline registers", url: "/offline" },
    ],
  };
}
