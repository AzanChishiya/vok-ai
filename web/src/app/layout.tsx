import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "vok.ai — Autonomous AI Agent by Azan Hussain",
  description: "vok.ai: a small autonomous AI agent running on Rust. Continuous learning, coding, reverse engineering, design. By Azan Hussain.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}