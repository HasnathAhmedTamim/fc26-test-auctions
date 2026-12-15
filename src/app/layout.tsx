import { Suspense, ViewTransition } from "react";
import type { Metadata } from "next";
import { Bebas_Neue, Sora } from "next/font/google";
import "./globals.css";
import { Navbar } from "@/components/layout/navbar";
import { Footer } from "@/components/layout/footer";
import { NavProgress } from "@/components/layout/nav-progress";
import { AuthSessionProvider } from "@/components/providers/session-provider";

const sora = Sora({
  subsets: ["latin"],
  variable: "--font-sans",
});

const bebasNeue = Bebas_Neue({
  subsets: ["latin"],
  weight: ["400"],
  variable: "--font-display",
});

export const metadata: Metadata = {
  title: { default: "FC26 Auction", template: "%s | FC26 Auction" },
  description: "Build your squad, bid live, dominate the tournament.",
};

// Wraps the app with shared providers and global navigation/footer chrome.
export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className={`${sora.variable} ${bebasNeue.variable} min-h-screen bg-slate-950 text-white antialiased`}>
        <AuthSessionProvider>
          <a
            href="#main-content"
            className="sr-only focus:fixed focus:left-4 focus:top-4 focus:z-100 focus:block focus:rounded-xl focus:bg-emerald-500 focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-black"
          >
            Skip to main content
          </a>
          <Suspense fallback={null}>
            <NavProgress />
          </Suspense>
          <Navbar />
          <main id="main-content" className="relative z-10" tabIndex={-1}>
            {/* Search-param-only updates (tagged "filter-update") skip the page crossfade; route changes still animate. */}
            <ViewTransition name="page" update={{ default: "auto", "filter-update": "none" }}>
              <div>{children}</div>
            </ViewTransition>
          </main>
          <Footer />
        </AuthSessionProvider>
      </body>
    </html>
  );
}