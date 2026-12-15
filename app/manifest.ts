import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Foundly · Lost & Found",
    short_name: "Foundly",
    description: "A kinder way to find what matters.",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    background_color: "#f7f6f2",
    theme_color: "#242136",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" }],
  };
}
