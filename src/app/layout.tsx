import type { Metadata, Viewport } from "next";
import { Fraunces, Inter } from "next/font/google";
import "./globals.css";
import { Toaster } from "@/components/ui/toaster";
import { PwaInstallPrompt } from "@/components/pwa-install-prompt";
import { siteUrl } from "@/lib/site";
import { copy } from "@/lib/copy";
import { FeedbackButton } from "@/components/commerce/feedback-button";

// Inter is bundled with the app so system-wide phone fonts cannot change
// Mudaala's typography. Fraunces remains ONLY for the logo wordmark and shop
// names - a market shop's name on a painted signboard is serif; nothing else
// in the app dresses up.
const fraunces = Fraunces({
  variable: "--font-fraunces",
  subsets: ["latin"],
});

// Self-hosted at build time by next/font: the same Inter files render on
// every phone and desktop, regardless of the device's custom system font.
const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  // Anchors every relative canonical/OG URL to one origin (ad pages depend on it).
  metadataBase: new URL(siteUrl),
  title: copy.app.metaTitle,
  description: copy.app.metaDescription,
  keywords: ["Mudaala", "marketplace", "local commerce", "Uganda", "Kampala", "offer", "request"],
  manifest: "/manifest.webmanifest",
  icons: {
    icon: "/mudaala-icon-v3.svg",
    apple: "/apple-touch-icon.png",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // Mobile-first, and phones have curves: viewport-fit=cover lets the page
  // paint edge to edge, and the sticky header pads itself with the safe-area
  // inset so a notch or a curved corner never eats the brand bar. In normal
  // browsers the inset is 0, so this is invisible there - it only earns
  // its keep where the hardware actually curves (standalone webviews, PWA).
  viewportFit: "cover",
  themeColor: "#0F3D2E",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className={`${inter.variable} ${fraunces.variable} antialiased bg-background text-foreground`}>
        {children}
        <FeedbackButton floating />
        <PwaInstallPrompt />
        <Toaster />
      </body>
    </html>
  );
}
