"use client";

import { FileSpreadsheet, Users } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { ApiError, api } from "@/lib/api";
import type { Audience, BroadcastOptions } from "@/lib/broadcast";
import { cn } from "@/lib/cn";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Spinner } from "@/components/ui/Spinner";
import { handleCompanyAuthError } from "../CompanyContext";
import { BroadcastHistory } from "./BroadcastHistory";
import { Composer } from "./Composer";
import { ContactsPicker } from "./ContactsPicker";
import { ExcelPicker } from "./ExcelPicker";

type Tab = "new" | "history";
type Source = "zoho" | "excel";

/**
 * Broadcast: one message (with files) to Zoho Books customers and vendors, or to the numbers in an
 * Excel file, sent from the company's WhatsApp a few at a time (backend/src/services/broadcast.ts).
 */
export function BroadcastWorkspace() {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("new");
  const [source, setSource] = useState<Source>("zoho");
  const [options, setOptions] = useState<BroadcastOptions | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [audience, setAudience] = useState<Audience | null>(null);
  // A new picker (empty choice) after each send.
  const [round, setRound] = useState(0);

  useEffect(() => {
    let alive = true;
    api<BroadcastOptions>("/app/broadcast/options")
      .then((o) => {
        if (!alive) return;
        setError(null);
        setOptions(o);
      })
      .catch((err) => {
        if (alive && !handleCompanyAuthError(err, router)) setError(err instanceof ApiError ? err.message : "Couldn't load the Broadcast page.");
      });
    return () => void (alive = false);
  }, [router, reload]);

  const choose = useCallback((a: Audience | null) => setAudience(a), []);

  const switchSource = (s: Source) => {
    setSource(s);
    setAudience(null);
  };

  return (
    <div className="mx-auto flex w-full max-w-[1240px] flex-col gap-5 p-4 md:p-6">
      <header className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-page font-semibold text-ink">Broadcast</h1>
          <p className="mt-0.5 text-sm text-text-2">Send one message to many people from your WhatsApp, a few at a time so the number stays safe.</p>
        </div>
        {options && (
          <p className="text-[13px] text-text-2">
            <span className="num font-semibold text-ink">{options.remainingToday}</span> of {options.dailyLimit} broadcast messages left today
          </p>
        )}
      </header>

      <div role="tablist" aria-label="Broadcast" className="flex gap-1 border-b border-border">
        {(
          [
            ["new", "New broadcast"],
            ["history", "History"],
          ] as const
        ).map(([v, label]) => (
          <button
            key={v}
            type="button"
            role="tab"
            aria-selected={tab === v}
            onClick={() => setTab(v)}
            className={cn(
              "-mb-px border-b-2 px-3 py-2 text-sm font-medium transition-colors",
              tab === v ? "border-accent text-accent" : "border-transparent text-text-2 hover:text-ink",
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {error && !options ? (
        <Alert tone="bad" action={<Button size="sm" onClick={() => setReload((n) => n + 1)}>Retry</Button>}>
          {error}
        </Alert>
      ) : !options ? (
        <div className="flex justify-center py-12">
          <Spinner className="size-6" />
        </div>
      ) : (
        <>
        {tab === "history" && <BroadcastHistory reload={reload} onNew={() => setTab("new")} />}
        {/* Kept (hidden) while History is open, so a draft isn't lost. */}
        <div className="flex flex-col gap-5" hidden={tab !== "new"}>
          {options.whatsapp === "not_linked" && (
            <Alert tone="warn" action={<Link href="/app/settings/whatsapp" className="text-sm font-medium text-accent hover:underline">Link WhatsApp</Link>}>
              WhatsApp isn&apos;t linked. Link it in Settings before sending a broadcast.
            </Alert>
          )}

          <section className="rounded-card border border-border bg-surface p-4 shadow-card md:p-5" aria-labelledby="bc-who">
            <div className="mb-4 flex flex-wrap items-center gap-3">
              <h2 id="bc-who" className="text-section font-semibold text-ink">
                1. Who gets it
              </h2>
              <div role="radiogroup" aria-label="Recipients from" className="ml-auto inline-flex rounded-md border border-border bg-bg p-0.5">
                {(
                  [
                    ["zoho", "Zoho Books contacts", Users],
                    ["excel", "Excel file", FileSpreadsheet],
                  ] as const
                ).map(([v, label, Icon]) => (
                  <button
                    key={v}
                    type="button"
                    role="radio"
                    aria-checked={source === v}
                    onClick={() => switchSource(v)}
                    className={cn(
                      "inline-flex h-8 items-center gap-1.5 rounded px-3 text-[13px] font-medium transition-colors",
                      source === v ? "bg-surface text-ink shadow-sm" : "text-text-2 hover:text-ink",
                    )}
                  >
                    <Icon className="size-4" strokeWidth={1.8} aria-hidden="true" />
                    {label}
                  </button>
                ))}
              </div>
            </div>
            {source === "zoho" ? <ContactsPicker key={`z${round}`} onChange={choose} /> : <ExcelPicker key={`x${round}`} onChange={choose} />}
          </section>

          <section className="rounded-card border border-border bg-surface p-4 shadow-card md:p-5" aria-labelledby="bc-what">
            <h2 id="bc-what" className="mb-4 text-section font-semibold text-ink">
              2. The message
            </h2>
            <Composer
              audience={audience}
              options={options}
              onSent={() => {
                setAudience(null);
                setRound((n) => n + 1);
                setReload((n) => n + 1);
                setTab("history");
              }}
            />
          </section>
        </div>
        </>
      )}
    </div>
  );
}
