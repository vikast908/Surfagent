import type { Metadata, Viewport } from "next";
import "./globals.css";
import { AgentProvider } from "@/context/AgentContext";

export const metadata: Metadata = {
  title: "SurfAgent — AI Browser Agent",
  description: "AI-powered browser automation agent",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  colorScheme: "dark",
  themeColor: "#0B0F14",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="dark">
      <body className="antialiased">
        <AgentProvider>
          {children}
        </AgentProvider>
      </body>
    </html>
  );
}
