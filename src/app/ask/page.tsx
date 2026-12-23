import type { Metadata } from "next";
import { AskPage } from "@/components/ask/AskPage";

export const metadata: Metadata = { title: "Ask ABWizard" };
export default function Page() {
  return <AskPage />;
}
