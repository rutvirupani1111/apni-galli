import type { Metadata } from "next";
import { Lost } from "@/components/lane/Lost";

export const metadata: Metadata = { title: "Page not found", robots: { index: false } };

export default function NotFound() {
  return <Lost line="This link does not lead to a page. A letter may be missing or out of place." />;
}
