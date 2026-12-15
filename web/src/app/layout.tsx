import type { Metadata, Viewport } from "next";
import { Instrument_Serif, Inter, JetBrains_Mono } from "next/font/google";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const instrument = Instrument_Serif({ subsets: ["latin"], weight: "400", style: ["normal", "italic"], variable: "--font-instrument", display: "swap" });
const jetbrains = JetBrains_Mono({ subsets: ["latin"], variable: "--font-jetbrains", display: "swap" });

export const metadata: Metadata = {
  title: "VOK.AI — Independent AI for code, research and design",
  description:
    "VOK.AI is an independent AI platform built by Azan Hussain: a Rust engine, local-first workspace, Supabase data and optional open-weight inference. Honest about its limits.",
  applicationName: "VOK.AI",
  authors: [{ name: "Azan Hussain" }],
  creator: "Azan Hussain",
  keywords: ["VOK.AI", "Rust AI", "open-weight", "coding agent", "research", "Azan Hussain"],
  openGraph: {
    title: "VOK.AI — Independent AI platform",
    description: "Rust engine, local-first workspace, open-weight inference. Built by Azan Hussain.",
    type: "website",
    siteName: "VOK.AI",
  },
  robots: { index: true, follow: true },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f3f0e8" },
    { media: "(prefers-color-scheme: dark)", color: "#100f0c" },
  ],
};

const themeScript = `(function(){try{var t=localStorage.getItem('vok:theme')||'system';var d=t==='dark'||(t==='system'&&window.matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.dataset.theme=d?'dark':'light';}catch(e){}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${instrument.variable} ${jetbrains.variable}`}>
      <body>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
        {children}
      </body>
    </html>
  );
}
