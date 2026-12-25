import type { Metadata } from "next";
import { Be_Vietnam_Pro, IBM_Plex_Mono } from "next/font/google";
import { NavigationProgress } from "@/components/NavigationProgress";
import { ToastProvider } from "@/components/ToastProvider";
import "@/styles/tokens.css";
import "@/styles/base.css";
import "@/styles/components.css";
import "@/styles/print.css";

const beVietnamPro = Be_Vietnam_Pro({
  subsets: ["vietnamese", "latin"],
  weight: ["300", "400", "500", "600"],
  variable: "--font-be-vietnam-pro",
  display: "swap",
});

const ibmPlexMono = IBM_Plex_Mono({
  subsets: ["latin", "vietnamese"],
  weight: ["400", "500"],
  variable: "--font-ibm-plex-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "EMS Tracker — Quản lý bưu kiện & Xác nhận QR",
  description:
    "Hệ thống theo dõi bưu kiện EMS gửi Đội Hành chính Tổng hợp với mã QR xác nhận một lần và thông báo webhook tự động.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="vi"
      className={`${beVietnamPro.variable} ${ibmPlexMono.variable}`}
    >
      <body>
        <NavigationProgress />
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
