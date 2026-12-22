import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  return { rules: [{ userAgent: "*", allow: "/", disallow: ["/studio", "/c/", "/try", "/demo/galla", "/api"] }] };
}
