import type { Metadata, Viewport } from "next";
import { Manrope } from "next/font/google";
import { Toaster } from "sonner";
import { SpeedInsights } from "@vercel/speed-insights/next";
import "./globals.css";

const defaultUrl =
  process.env.NEXT_PUBLIC_SITE_URL ||
  (process.env.VERCEL_URL
    ? `https://${process.env.VERCEL_URL}`
    : "http://127.0.0.1:3000");

export const viewport: Viewport = {
  themeColor: "#0f172a",
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  // Android: the page shrinks to the space above the keyboard, so a dialog's buttons stay in reach.
  interactiveWidget: "resizes-content",
};

export const metadata: Metadata = {
  metadataBase: new URL(defaultUrl),
  title: {
    default: "Lumina LMS",
    template: "%s | Lumina LMS",
  },
  description: "Library system of STI College Alabang: search the catalog, reserve books, and track borrowing and library visits.",
  keywords: ["Library Management", "LMS", "Education", "Inventory", "Books"],
  authors: [{ name: "Lumina Team" }],
  creator: "Lumina LMS",
  openGraph: {
    type: "website",
    locale: "en_US",
    url: defaultUrl,
    title: "Lumina LMS | STI College Alabang Library",
    description: "Search the catalog, reserve a copy for pickup and keep track of what you have borrowed.",
    siteName: "Lumina LMS",
  },
  twitter: {
    card: "summary_large_image",
    title: "Lumina LMS",
    description: "STI College Alabang Library",
  },
};

const appSans = Manrope({
  variable: "--font-app-sans",
  display: "swap",
  subsets: ["latin"],
});

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={appSans.variable} suppressHydrationWarning>
      <head />
      <body className={`${appSans.className} antialiased`}>
        {children}
        <Toaster position="bottom-right" richColors />
        <SpeedInsights />
      </body>
    </html>
  );
}
