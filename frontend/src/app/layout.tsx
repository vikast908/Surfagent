import type { Metadata, Viewport } from "next";
import "@fontsource-variable/archivo/wdth.css";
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

// Apply the saved or system theme before first paint to avoid a flash of the wrong theme.
const themeInitScript = `(function(){var t;try{t=localStorage.getItem('surfagent_theme');}catch(e){}if(t!=='light'&&t!=='dark'){t=matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';}document.documentElement.setAttribute('data-theme',t);})();`;

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" data-theme="light" suppressHydrationWarning>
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
