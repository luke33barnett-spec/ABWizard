import type { Metadata } from "next";
import { PresentPage } from "@/components/present/PresentPage";

export const metadata: Metadata = { title: "Presentation" };
export default function Page() {
  return <PresentPage />;
}
