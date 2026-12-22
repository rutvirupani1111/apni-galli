import { ImageResponse } from "next/og";

// The share image for Apni Galli's own pages: what it is, in one line.
export const alt = "Apni Galli: a free website for your small business";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OgImage() {
  return new ImageResponse(
    (
      <div style={{ width: 1200, height: 630, display: "flex", flexDirection: "column", justifyContent: "center", padding: "0 90px", background: "linear-gradient(#FFD9A8, #FFEFD2)", color: "#1E1B18" }}>
        <div style={{ display: "flex", alignSelf: "flex-start", padding: "10px 26px", background: "#E5317A", color: "#FFF4E0", border: "6px solid #1E1B18", borderRadius: 10, fontSize: 44, fontWeight: 700 }}>Apni Galli</div>
        <div style={{ display: "flex", marginTop: 40, fontSize: 76, fontWeight: 800, lineHeight: 1.05 }}>A free website for your small business.</div>
        <div style={{ display: "flex", marginTop: 28, fontSize: 34, lineHeight: 1.3, maxWidth: 980 }}>Show your work, take bookings and orders, and answer customer questions, all in one inbox.</div>
      </div>
    ),
    size,
  );
}
