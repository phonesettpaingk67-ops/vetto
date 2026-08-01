import type { Metadata, Viewport } from "next";
import "./globals.css";

const ICON =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 96 96'%3E%3Crect width='96' height='96' rx='22' fill='%2314171b'/%3E%3Cpath d='M48 16 L76 26 v24 c0 17-11 26-28 32-17-6-28-15-28-32V26z' fill='none' stroke='%23e0a94a' stroke-width='6' stroke-linejoin='round'/%3E%3Cpath d='M36 40 L48 64 L60 40' fill='none' stroke='%23eff1f3' stroke-width='7' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E";

export const metadata: Metadata = {
  title: "Vetto — Backer Protection Protocol",
  description:
    "Crowdfunding where backers can veto a release before funds move, and claim from a mutual pool when delivery fails.",
  icons: { icon: ICON, apple: ICON },
  appleWebApp: { title: "Vetto", capable: true },
};

export const viewport: Viewport = {
  themeColor: "#15120d",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link
          href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500;600&family=IBM+Plex+Sans:wght@400;500;600&display=swap"
          rel="stylesheet"
        />
      </head>
      <body data-theme="dark">{children}</body>
    </html>
  );
}
