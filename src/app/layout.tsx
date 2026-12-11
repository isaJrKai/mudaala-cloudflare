import type { Metadata, Viewport } from "next";
import { Fraunces } from "next/font/google";
import "./globals.css";
import "./liquid-glass.css";
import { Toaster } from "@/components/ui/toaster";
import { PwaInstallPrompt } from "@/components/pwa-install-prompt";
import { siteUrl } from "@/lib/site";
import { copy } from "@/lib/copy";
import { FeedbackButton } from "@/components/commerce/feedback-button";
import { headers } from "next/headers";

// Body type is ONE sans: Inter where a device has it, system-ui otherwise
// (see globals.css). The display serif is kept ONLY for the logo wordmark
// and shop names - a market shop's name on a painted signboard is serif;
// nothing else in the app dresses up.
const fraunces = Fraunces({
  variable: "--font-fraunces",
  subsets: ["latin"],
});

const brandStructuredData = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebSite",
      "@id": `${siteUrl}/#website`,
      url: `${siteUrl}/`,
      name: "Mudaala",
      alternateName: "Mudaala Uganda",
      inLanguage: "en",
      publisher: { "@id": `${siteUrl}/#organization` },
    },
    {
      "@type": "Organization",
      "@id": `${siteUrl}/#organization`,
      name: "Mudaala",
      url: `${siteUrl}/`,
      logo: {
        "@type": "ImageObject",
        url: `${siteUrl}/apple-touch-icon.png`,
      },
    },
  ],
};

export const metadata: Metadata = {
  // Anchors every relative canonical/OG URL to one origin (ad pages depend on it).
  metadataBase: new URL(siteUrl),
  title: copy.app.metaTitle,
  description: copy.app.metaDescription,
  keywords: ["Mudaala", "marketplace", "local commerce", "Uganda", "Kampala", "offer", "request"],
  manifest: "/manifest.webmanifest",
  icons: {
    // Google Search's favicon crawler supports PNG; use the existing square
    // raster brand asset rather than relying on SVG favicon support.
    icon: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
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

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const nonce = (await headers()).get('x-nonce') ?? undefined
  return (
    <html lang="en" suppressHydrationWarning>
      <body className={`${fraunces.variable} antialiased bg-background text-foreground`}>
        <script
          type="application/ld+json"
          nonce={nonce}
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(brandStructuredData).replace(/</g, "\\u003c"),
          }}
        />
        {children}
        <FeedbackButton floating />
        <PwaInstallPrompt />
        <Toaster />
      </body>
    </html>
  );
}
