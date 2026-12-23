import type { Metadata } from "next";
import { Suspense } from "react";
import { ReportsPage } from "@/components/report/ReportsPage";

export const metadata: Metadata = { title: "Reports" };
export default function Page() {
  return (
    <Suspense fallback={<div className="skeleton h-96 w-full" />}>
      <ReportsPage />
    </Suspense>
  );
}
