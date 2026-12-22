import type { Metadata, Viewport } from "next";
import { Mukta, Rozha_One } from "next/font/google";
import "./globals.css";
import { baseUrl } from "@/lib/url";

// Two families: Mukta for text and Rozha One for headings. Both carry Latin and Devanagari.
const body = Mukta({ weight: ["400", "600"], subsets: ["latin", "devanagari"], variable: "--f-body", preload: true, display: "swap" });
const mast = Rozha_One({ weight: "400", subsets: ["latin", "devanagari"], variable: "--f-mast", preload: false, display: "swap" });

const DESCRIPTION = "A free website for your small business. Show your work, take bookings and orders, and answer customer questions, all in one inbox.";

export const metadata: Metadata = {
  metadataBase: new URL(baseUrl()),
  title: { default: "Apni Galli", template: "%s | Apni Galli" },
  description: DESCRIPTION,
  openGraph: { type: "website", siteName: "Apni Galli", title: "Apni Galli: a free website for your small business", description: DESCRIPTION },
  twitter: { card: "summary_large_image" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#FFF4E0",
};

// Reads the per-device Reduce motion and Simple view choices before first paint, so nothing flashes.
const boot = `try{var d=document.documentElement,s=localStorage;var c=s.getItem('galli-calm');if(c==='1')d.dataset.calm='1';var p=s.getItem('galli-saada');var n=navigator,lp=p==='1'||(p===null&&((n.deviceMemory&&n.deviceMemory<4)||(n.hardwareConcurrency&&n.hardwareConcurrency<=4)||(n.connection&&n.connection.saveData)));if(lp)d.dataset.saada='1';}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${body.variable} ${mast.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: boot }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
