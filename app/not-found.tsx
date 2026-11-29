import type { Metadata } from "next";
import { Lost } from "@/components/lane/Lost";

export const metadata: Metadata = { title: "Yeh rasta nahi mila", robots: { index: false } };

export default function NotFound() {
  return <Lost title="Yeh rasta nahi mila" line="Link mein shayad ek akshar idhar udhar ho gaya. Galli wall pe saari khuli galliyan hain, ya ghar wapas chalo." />;
}
