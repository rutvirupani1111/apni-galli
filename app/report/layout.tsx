import type { Metadata } from "next";

export const metadata: Metadata = { title: "Report a website", robots: { index: false } };

export default function ReportLayout({ children }: { children: React.ReactNode }) {
  return children;
}
