import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import { GeistSans } from "geist/font/sans";
import { DataProvider } from "@/components/providers/DataProvider";
import { InspectorProvider } from "@/components/providers/InspectorProvider";
import { ScanProvider } from "@/components/providers/ScanProvider";
import { AppShell } from "@/components/shell/AppShell";
import { MethodologyProvider } from "@/components/shell/Methodology";
import { THEME_SCRIPT } from "@/components/shell/theme-script";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "ABWizard · Alabama Baseball", template: "%s · ABWizard" },
  description: "Hitter approach, count and sequence analysis for Alabama Baseball. Data stays in the browser.",
  robots: { index: false, follow: false },
};
export const viewport: Viewport = { themeColor: "#090e17", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" data-theme="dark" className={GeistSans.variable} suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} /></head>
      <body className="min-h-dvh">
        <DataProvider>
          <ScanProvider>
            <MethodologyProvider>
              <InspectorProvider>
                {/* The shell reads the address, which is only known at request time on /hitters/[name]. */}
                <Suspense fallback={null}><AppShell>{children}</AppShell></Suspense>
              </InspectorProvider>
            </MethodologyProvider>
          </ScanProvider>
        </DataProvider>
      </body>
    </html>
  );
}
