import type { MetadataRoute } from "next";

// Installable donor surface (phase 1, slice 6). An alert has to be able to take over the screen
// from a home-screen icon, not sit in a browser tab that is easy to ignore.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "BloodRide BD",
    short_name: "BloodRide",
    description: "Give blood when it is close by. We handle the ride there and back.",
    start_url: "/donor",
    display: "standalone",
    orientation: "portrait",
    background_color: "#ffffff",
    theme_color: "#E11D48",
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
    ],
  };
}
