import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { APP_DESCRIPTION, APP_NAME_DISPLAY } from "@/config/constants";
import { ThemeInit } from "@/components/shared/theme-init";
import { PostHogProvider, PostHogPageView } from "@/components/providers/posthog-provider";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: APP_NAME_DISPLAY,
  description: APP_DESCRIPTION,
  icons: {
    icon: [
      { url: "/Veben-icon-light.png", media: "(prefers-color-scheme: light)" },
      { url: "/Veben-icon-dark.png", media: "(prefers-color-scheme: dark)" },
    ],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable}`}
      suppressHydrationWarning
    >
      <body className="font-sans antialiased">
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var t=localStorage.getItem("veben-theme");var dark;if(t==="system"){dark=window.matchMedia("(prefers-color-scheme: dark)").matches;}else if(t==="light"){dark=false;}else{dark=true;}document.documentElement.classList.toggle("dark",dark);}catch(e){document.documentElement.classList.add("dark");}})();`,
          }}
        />
        <ThemeInit />
        <PostHogProvider>
          <PostHogPageView />
          {children}
        </PostHogProvider>
      </body>
    </html>
  );
}