import type { Metadata } from "next";
import "./globals.css";
import "./account-controls.css";
import "./inbox.css";
import "./item-status.css";
import "./legal-pages.css";
import { PwaRegister } from "@/components/pwa-install";
import { SuccessToast } from "@/components/success-toast";
import { ClearBrowserDemoData } from "@/components/clear-browser-demo-data";

export const metadata: Metadata = {
  title: "Foundly — Good things find their way back",
  description:
    "A kinder, smarter way to reconnect people with the things they have lost.",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Foundly", statusBarStyle: "default" },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" data-scroll-behavior="smooth">
      <body><PwaRegister /><SuccessToast /><ClearBrowserDemoData />{children}</body>
    </html>
  );
}
