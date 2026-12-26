import type { Metadata, Viewport } from "next";
import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
import "./globals.css";
import { AgentProvider } from "@/context/AgentContext";

export const metadata: Metadata = {
  title: "SurfAgent",
  description: "Give an AI agent a task, watch it work in a real browser, and take over at any time.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  colorScheme: "dark light",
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
        {/* The app sets the colour from the active theme's background token. */}
        <meta name="theme-color" content="" />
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
