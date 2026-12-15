import type { Metadata } from "next";

export const metadata: Metadata = {
  // A plain string here would reset the root "%s | FC26 Auction" template for every
  // page under /players, so re-declare the template explicitly.
  title: { default: "Players", template: "%s | FC26 Auction" },
  description: "Browse and scout players from the active auction pool.",
};

export default function PlayersLayout({ children }: { children: React.ReactNode }) {
  return children;
}
