import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // pdf.js loads its own worker file at runtime, so it must not be bundled.
  serverExternalPackages: ["pdfjs-dist"],
};

export default nextConfig;
