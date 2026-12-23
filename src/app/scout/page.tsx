import type { Metadata } from "next";
import { ScoutPage } from "@/components/scout/ScoutPage";

export const metadata: Metadata = { title: "Auto-Scout" };
export default function Page() {
  return <ScoutPage />;
}
