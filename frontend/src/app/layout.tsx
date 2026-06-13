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
  colorScheme: "dark light",
  themeColor: "#0B0F14",
};

// Apply the persisted theme before first paint to avoid a flash of the wrong theme.
const themeInitScript = `(function(){try{var t=localStorage.getItem('surfagent_theme');if(t==='light'||t==='dark'){document.documentElement.setAttribute('data-theme',t);}}catch(e){}})();`;

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" data-theme="dark">
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body className="antialiased">
        <AgentProvider>
          {children}
        </AgentProvider>
      </body>
    </html>
  );
}
