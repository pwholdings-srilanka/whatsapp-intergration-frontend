import type { Metadata } from "next";
import { Suspense } from "react";
import { BroadcastWorkspace } from "@/components/company/broadcast/BroadcastWorkspace";

export const metadata: Metadata = { title: "Broadcast" };

/** Browser-only portal (CompanyShell bails out of server rendering); skip instant-navigation validation. */
export const instant = false;

export default function Page() {
  return (
    <Suspense>
      <BroadcastWorkspace />
    </Suspense>
  );
}
