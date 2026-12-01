import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Vaani — speech to text",
  description: "Live multilingual speech transcription and transcript history.",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
