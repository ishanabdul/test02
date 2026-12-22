import "@redbelt/ui/styles.css";
import type { Metadata, Viewport } from "next";
import { connection } from "next/server";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: { default: "Red Belt Academy ERP", template: "%s · Red Belt Academy ERP" },
  robots: { index: false, follow: false },
  applicationName: "Red Belt Academy ERP",
  // Added to an iPhone home screen, it opens full screen under this name (icon: app/apple-icon.png).
  appleWebApp: { capable: true, title: "Red Belt", statusBarStyle: "default" },
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#18203a" };

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Render per request so the CSP nonce set in proxy.ts reaches every script tag.
  await connection();
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
