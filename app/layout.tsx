import type { Metadata, Viewport } from "next";
import { Noto_Sans_TC } from "next/font/google";
import BottomNav from "@/components/BottomNav";
import ServiceWorker from "@/components/ServiceWorker";
import "./globals.css";

const noto = Noto_Sans_TC({ weight: ["400", "500", "700", "900"], subsets: ["latin"], variable: "--font-noto", display: "swap" });

export const metadata: Metadata = {
  title: { default: "黑皮羽球", template: "%s｜黑皮羽球" },
  description: "羽球團報名與排點",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icon.svg", apple: "/icon.svg" },
  appleWebApp: { capable: true, title: "黑皮羽球", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  themeColor: "#FFF6EA",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-Hant" className={noto.variable}>
      <body>
        {children}
        <BottomNav />
        <ServiceWorker />
      </body>
    </html>
  );
}
