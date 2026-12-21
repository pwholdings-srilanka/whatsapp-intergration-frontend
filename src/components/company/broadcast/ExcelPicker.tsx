"use client";

import { ChevronLeft, ChevronRight, FileSpreadsheet, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ApiError, api } from "@/lib/api";
import { CHECK_ROUND, MAX_IMPORT_BYTES, type Audience, type ImportResult } from "@/lib/broadcast";
import { formatSize } from "../AttachFiles";
import { Alert } from "@/components/ui/Alert";
import { Button, IconButton } from "@/components/ui/Button";
import { FilterChips } from "@/components/ui/FilterChips";
import { Spinner } from "@/components/ui/Spinner";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { useToast } from "@/components/ui/Toast";
import { handleCompanyAuthError } from "../CompanyContext";

const ACCEPT = ".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv";
const PAGE_SIZE = 50;
type View = "all" | "yes" | "no" | "unknown";

function base64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",", 2)[1] ?? "");
    r.onerror = () => reject(r.error ?? new Error("read failed"));
    r.readAsDataURL(file);
  });
}

/** Mobile numbers read from an Excel or CSV file (on the server, nothing stored), checked on WhatsApp. */
export function ExcelPicker({ onChange }: { onChange: (a: Audience | null) => void }) {
  const router = useRouter();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<{ name: string; size: number } | null>(null);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  /** phone → on WhatsApp (numbers checked so far). */
  const [checked, setChecked] = useState<Map<string, boolean>>(() => new Map());
  const [check, setCheck] = useState<{ done: number; total: number } | null>(null);
  const stopCheck = useRef(false);
  const [view, setView] = useState<View>("all");
  const [page, setPage] = useState(1);

  // Everyone except numbers known not to use WhatsApp (the rest are checked again before sending).
  const numbers = result?.numbers ?? [];
  useEffect(() => {
    const chosen = (result?.numbers ?? []).filter((n) => checked.get(n.phone) !== false);
    onChange(chosen.length ? { source: "excel", count: chosen.length, recipients: chosen } : null);
  }, [result, checked, onChange]);

  const read = async (f: File) => {
    setError(null);
    const name = f.name.toLowerCase();
    if (name.endsWith(".xls")) return setError("This is an old Excel (.xls) file. Open it in Excel, choose Save As → Excel Workbook (.xlsx), and upload that.");
    if (!name.endsWith(".xlsx") && !name.endsWith(".csv")) return setError("Choose an Excel (.xlsx) or CSV file.");
    if (f.size > MAX_IMPORT_BYTES) return setError(`“${f.name}” is ${formatSize(f.size)}. The file can be up to 3 MB.`);
    if (!f.size) return setError(`“${f.name}” is empty.`);
    setReading(true);
    setFile({ name: f.name, size: f.size });
    setResult(null);
    setChecked(new Map());
    setView("all");
    setPage(1);
    try {
      setResult(await api<ImportResult>("/app/broadcast/import", { body: { name: f.name, data: await base64(f) } }));
    } catch (err) {
      if (handleCompanyAuthError(err, router)) return;
      setFile(null);
      setError(err instanceof ApiError ? err.message : "Couldn't read this file.");
    } finally {
      setReading(false);
    }
  };

  const reset = () => {
    stopCheck.current = true;
    setFile(null);
    setResult(null);
    setChecked(new Map());
    setError(null);
  };

  const checkAll = async () => {
    const todo = numbers.map((n) => n.phone).filter((p) => !checked.has(p));
    if (!todo.length) return;
    stopCheck.current = false;
    setCheck({ done: 0, total: todo.length });
    let done = 0;
    try {
      for (let i = 0; i < todo.length && !stopCheck.current; i += CHECK_ROUND) {
        const r = await api<{ results: { phone: string; onWhatsApp: boolean }[] }>("/app/broadcast/check", { body: { phones: todo.slice(i, i + CHECK_ROUND) } });
        setChecked((m) => {
          const n = new Map(m);
          for (const x of r.results) n.set(x.phone, x.onWhatsApp);
          return n;
        });
        done += r.results.length;
        setCheck({ done, total: todo.length });
      }
    } catch (err) {
      if (!handleCompanyAuthError(err, router)) toast.show(err instanceof ApiError ? err.message : "Couldn't check the numbers on WhatsApp.", { tone: "error" });
    } finally {
      setCheck(null);
    }
  };

  if (!result) {
    return (
      <div className="flex flex-col gap-3">
        <button
          type="button"
          onClick={() => input.current?.click()}
          disabled={reading}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const f = e.dataTransfer.files[0];
            if (f) void read(f);
          }}
          className="flex flex-col items-center gap-2 rounded-card border-2 border-dashed border-border-strong bg-bg px-6 py-10 text-center transition-colors hover:border-accent hover:bg-accent-soft/40 disabled:cursor-wait"
        >
          {reading ? <Spinner className="size-8" /> : <FileSpreadsheet className="size-9 text-ok" strokeWidth={1.5} aria-hidden="true" />}
          <span className="text-sm font-medium text-ink">{reading ? `Reading ${file?.name ?? "the file"}…` : "Choose an Excel or CSV file, or drop it here"}</span>
          <span className="text-[12px] text-muted">
            .xlsx or .csv, up to 3 MB. A column named Mobile, Phone or WhatsApp is used if there is one; a Name column fills {"{name}"}.
          </span>
        </button>
        <input
          ref={input}
          type="file"
          accept={ACCEPT}
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void read(f);
            e.target.value = "";
          }}
        />
        {error && <Alert tone="bad">{error}</Alert>}
      </div>
    );
  }

  const yes = numbers.filter((n) => checked.get(n.phone) === true).length;
  const no = numbers.filter((n) => checked.get(n.phone) === false).length;
  const unknown = numbers.length - yes - no;
  const shown = numbers.filter((n) => {
    const c = checked.get(n.phone);
    return view === "all" || (view === "yes" ? c === true : view === "no" ? c === false : c === undefined);
  });
  const pages = Math.max(1, Math.ceil(shown.length / PAGE_SIZE));
  const at = Math.min(page, pages);
  const slice = shown.slice((at - 1) * PAGE_SIZE, at * PAGE_SIZE);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3 rounded border border-border bg-bg px-3 py-2.5">
        <FileSpreadsheet className="size-6 shrink-0 text-ok" strokeWidth={1.5} aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-medium text-ink">{file?.name}</span>
          <span className="block text-[12px] text-muted">
            <span className="num">{numbers.length.toLocaleString("en")}</span> mobile numbers found
            {result.phoneColumns.length > 0 && ` in ${result.phoneColumns.join(", ")}`}
            {result.duplicates > 0 && ` · ${result.duplicates.toLocaleString("en")} repeated (sent once)`}
          </span>
        </span>
        <IconButton label="Choose another file" onClick={reset} className="size-8">
          <X className="size-4" strokeWidth={1.8} />
        </IconButton>
      </div>

      {result.truncated && <Alert tone="warn">The file has more numbers than one broadcast can take. Only the first {numbers.length.toLocaleString("en")} are used.</Alert>}
      {result.invalidCount > 0 && (
        <Alert tone="warn">
          {result.invalidCount.toLocaleString("en")} {result.invalidCount === 1 ? "entry isn't" : "entries aren't"} a mobile number and will be left out
          {result.invalid.length > 0 && (
            <>
              : <span className="num">{result.invalid.slice(0, 8).join(", ")}</span>
              {result.invalidCount > 8 && "…"}
            </>
          )}
        </Alert>
      )}

      <div className="flex flex-wrap items-center gap-3 rounded border border-border bg-bg px-3 py-2 text-[13px]">
        {check ? (
          <>
            <Spinner className="size-4" />
            <span className="text-text-2" aria-live="polite">
              Checking numbers on WhatsApp… <span className="num">{check.done.toLocaleString("en")}</span> of{" "}
              <span className="num">{check.total.toLocaleString("en")}</span>
            </span>
            <Button size="sm" variant="ghost" className="ml-auto" onClick={() => (stopCheck.current = true)}>
              Stop
            </Button>
          </>
        ) : unknown > 0 ? (
          <>
            <span className="text-text-2">Only numbers on WhatsApp get the message. Check them first to see who will.</span>
            <Button size="sm" className="ml-auto" onClick={checkAll}>
              Check {unknown.toLocaleString("en")} numbers on WhatsApp
            </Button>
          </>
        ) : (
          <span className="text-text-2">
            <span className="num font-medium text-ok">{yes.toLocaleString("en")}</span> on WhatsApp ·{" "}
            <span className="num font-medium text-bad">{no.toLocaleString("en")}</span> not on WhatsApp (left out)
          </span>
        )}
      </div>

      <FilterChips<View>
        label="Show numbers"
        value={view}
        onChange={(v) => {
          setView(v);
          setPage(1);
        }}
        chips={[
          { value: "all", label: "All", count: numbers.length },
          { value: "yes", label: "On WhatsApp", count: yes },
          { value: "unknown", label: "Not checked", count: unknown },
          { value: "no", label: "Not on WhatsApp", count: no },
        ]}
      />

      {slice.length ? (
        <div className="overflow-x-auto rounded border border-border">
          <table className="w-full text-sm">
            <thead className="bg-bg text-left text-[12px] font-medium tracking-wide text-muted uppercase">
              <tr>
                <th className="px-3 py-2">Mobile</th>
                <th className="px-3 py-2">Name</th>
                <th className="px-3 py-2">WhatsApp</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-divider">
              {slice.map((n) => {
                const c = checked.get(n.phone);
                return (
                  <tr key={n.phone}>
                    <td className="num px-3 py-2">{n.phone}</td>
                    <td className="px-3 py-2 text-text-2">{n.name ?? <span className="text-muted">—</span>}</td>
                    <td className="px-3 py-2">
                      {c === true ? (
                        <StatusBadge tone="ok">On WhatsApp</StatusBadge>
                      ) : c === false ? (
                        <StatusBadge tone="bad">Not on WhatsApp</StatusBadge>
                      ) : (
                        <span className="text-[12px] text-muted">Not checked</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="rounded border border-dashed border-border px-4 py-6 text-center text-sm text-muted">No numbers here.</p>
      )}

      {pages > 1 && (
        <div className="flex items-center justify-end gap-2 text-[13px] text-text-2">
          <span className="num">
            Page {at} of {pages}
          </span>
          <IconButton label="Previous page" disabled={at <= 1} onClick={() => setPage(at - 1)} className="size-8">
            <ChevronLeft className="size-4" strokeWidth={1.8} />
          </IconButton>
          <IconButton label="Next page" disabled={at >= pages} onClick={() => setPage(at + 1)} className="size-8">
            <ChevronRight className="size-4" strokeWidth={1.8} />
          </IconButton>
        </div>
      )}
    </div>
  );
}
