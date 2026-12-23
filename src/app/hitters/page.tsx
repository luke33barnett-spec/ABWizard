import type { Metadata } from "next";
import { HittersPage } from "@/components/hitter/HittersPage";

export const metadata: Metadata = { title: "Hitters" };
export default function Page() {
  return <HittersPage />;
}
