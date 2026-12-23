import type { Metadata } from "next";
import { Suspense } from "react";
import { ComparePage } from "@/components/compare/ComparePage";

export const metadata: Metadata = { title: "Compare" };
export default function Page() {
  return (
    <Suspense fallback={<div className="skeleton h-96 w-full" />}>
      <ComparePage />
    </Suspense>
  );
}
