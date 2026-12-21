"use client";

import { ChevronLeft, ChevronRight, RefreshCw, Search, Users } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ApiError, api } from "@/lib/api";
import { CHECK_ROUND, type Audience, type ContactFilter, type ContactsStatus, type ContactTypeFilter, type ContactView, type Paged, type WaFilter } from "@/lib/broadcast";
import { cn } from "@/lib/cn";
import { formatRelative } from "@/lib/format";
import { Alert } from "@/components/ui/Alert";
import { Button, IconButton } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { FilterChips } from "@/components/ui/FilterChips";
import { Spinner } from "@/components/ui/Spinner";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { useToast } from "@/components/ui/Toast";
import { handleCompanyAuthError } from "../CompanyContext";

const PAGE_SIZE = 50;
const POLL_MS = 3000;

const query = (f: ContactFilter, page: number, pageSize = PAGE_SIZE) => {
  const p = new URLSearchParams({ type: f.type, wa: f.wa, page: String(page), pageSize: String(pageSize) });
  if (f.q) p.set("q", f.q);
  return `/app/broadcast/contacts?${p}`;
};

const usable = (c: ContactView) => c.phoneStatus === "ok" && !c.optedOut && c.onWhatsApp !== false;

/** Zoho Books customers and vendors: load them, check who uses WhatsApp, and pick who gets the broadcast. */
export function ContactsPicker({ onChange }: { onChange: (a: Audience | null) => void }) {
  const router = useRouter();
  const toast = useToast();
  const [status, setStatus] = useState<ContactsStatus | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState<ContactFilter>({ type: "all", wa: "any" });
  const [qInput, setQInput] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Paged<ContactView> | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [allMatching, setAllMatching] = useState(false);
  const [check, setCheck] = useState<{ done: number; total: number } | null>(null);
  const stopCheck = useRef(false);
  const wasSyncing = useRef(false);

  const fail = (err: unknown, fallback: string) => {
    if (!handleCompanyAuthError(err, router)) toast.show(err instanceof ApiError ? err.message : fallback, { tone: "error" });
  };

  // Status (and again while a sync runs).
  const syncing = status ? status.sync.state === "queued" || status.sync.state === "running" : false;
  useEffect(() => {
    let alive = true;
    const read = () =>
      api<ContactsStatus>("/app/broadcast/contacts/status")
        .then((s) => {
          if (!alive) return;
          setStatusError(null);
          const running = s.sync.state === "queued" || s.sync.state === "running";
          if (wasSyncing.current && !running) setReload((n) => n + 1); // a sync just finished: show the new list
          wasSyncing.current = running;
          setStatus(s);
        })
        .catch((err) => {
          if (alive && !handleCompanyAuthError(err, router)) setStatusError(err instanceof ApiError ? err.message : "Couldn't load your Zoho Books contacts.");
        });
    void read();
    if (!syncing) return () => void (alive = false);
    const t = setInterval(read, POLL_MS);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [router, syncing]);

  // Search as you type (after a short pause).
  useEffect(() => {
    const q = qInput.trim() || undefined;
    if (q === filter.q) return;
    const t = setTimeout(() => {
      setFilter((f) => ({ ...f, q }));
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [qInput, filter.q]);

  const enabled = Boolean(status?.enabled);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    api<Paged<ContactView>>(query(filter, page))
      .then((r) => {
        if (!alive) return;
        setListError(null);
        setData(r);
      })
      .catch((err) => {
        if (alive && !handleCompanyAuthError(err, router)) setListError(err instanceof ApiError ? err.message : "Couldn't load the contacts.");
      });
    return () => void (alive = false);
  }, [enabled, filter, page, reload, router]);

  // Tell the page who is chosen.
  const total = data?.total ?? 0;
  useEffect(() => {
    if (allMatching) onChange(total ? { source: "zoho", count: total, all: filter } : null);
    else onChange(selected.size ? { source: "zoho", count: selected.size, contactIds: [...selected] } : null);
  }, [allMatching, selected, filter, total, onChange]);

  const changeFilter = (p: Partial<ContactFilter>) => {
    setFilter((f) => ({ ...f, ...p }));
    setPage(1);
  };

  const load = async () => {
    setLoading(true);
    try {
      setStatus(await api<ContactsStatus>("/app/broadcast/contacts/load", { body: {} }));
      toast.show("Loading your customers and vendors from Zoho Books…");
    } catch (err) {
      fail(err, "Couldn't start loading the contacts.");
    } finally {
      setLoading(false);
    }
  };

  /** Asks WhatsApp about every number not checked yet (that matches the filter), in rounds. */
  const checkAll = async () => {
    stopCheck.current = false;
    const seen = new Set<string>();
    let done = 0;
    setCheck({ done: 0, total: 0 });
    try {
      while (!stopCheck.current) {
        const r = await api<Paged<ContactView>>(query({ ...filter, wa: "unknown" }, 1, CHECK_ROUND));
        const phones = [...new Set(r.items.map((c) => c.phone).filter((p): p is string => Boolean(p) && !seen.has(p!)))];
        if (!phones.length) break;
        for (const p of phones) seen.add(p);
        setCheck({ done, total: done + r.total });
        await api("/app/broadcast/check", { body: { phones } });
        done += phones.length;
        setCheck({ done, total: Math.max(done, done + r.total - phones.length) });
      }
      toast.show(done ? `Checked ${done.toLocaleString("en")} numbers on WhatsApp.` : "Every number is already checked.", { tone: "success" });
    } catch (err) {
      fail(err, "Couldn't check the numbers on WhatsApp.");
    } finally {
      setCheck(null);
      setReload((n) => n + 1);
    }
  };

  if (statusError) {
    return (
      <Alert tone="bad" action={<Button size="sm" onClick={() => window.location.reload()}>Retry</Button>}>
        {statusError}
      </Alert>
    );
  }
  if (!status) {
    return (
      <div className="flex justify-center py-10">
        <Spinner className="size-6" />
      </div>
    );
  }

  if (!status.enabled) {
    return (
      <EmptyState
        title="Load your Zoho Books contacts"
        description="Bring in your customers and vendors with their mobile numbers. They stay up to date with every sync after that."
        action={
          <Button variant="primary" icon={<Users className="size-4" strokeWidth={1.8} />} loading={loading} onClick={load}>
            Load customers and vendors
          </Button>
        }
      />
    );
  }

  const items = data?.items ?? [];
  const pageIds = items.filter(usable).map((c) => c.id);
  const pageAll = pageIds.length > 0 && pageIds.every((id) => selected.has(id));
  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const togglePage = () => {
    setAllMatching(false);
    setSelected((s) => {
      const n = new Set(s);
      for (const id of pageIds) {
        if (pageAll) n.delete(id);
        else n.add(id);
      }
      return n;
    });
  };
  const clear = () => {
    setAllMatching(false);
    setSelected(new Set());
  };
  const from = total ? (page - 1) * PAGE_SIZE + 1 : 0;
  const to = Math.min(total, page * PAGE_SIZE);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-text-2">
        <span>
          <span className="num font-medium text-ink">{status.counts.customers.toLocaleString("en")}</span> customers ·{" "}
          <span className="num font-medium text-ink">{status.counts.vendors.toLocaleString("en")}</span> vendors ·{" "}
          <span className="num font-medium text-ink">{status.counts.withNumber.toLocaleString("en")}</span> with a mobile number
        </span>
        <span className="text-muted">
          {syncing ? (
            <span className="inline-flex items-center gap-1.5">
              <Spinner className="size-3.5" /> Loading from Zoho Books…
            </span>
          ) : (
            `Updated ${formatRelative(status.syncedAt)}`
          )}
        </span>
        <Button size="sm" variant="ghost" className="ml-auto" icon={<RefreshCw className="size-4" strokeWidth={1.8} />} disabled={syncing} onClick={load}>
          Update from Zoho
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <FilterChips<ContactTypeFilter>
          label="Contact type"
          value={filter.type}
          onChange={(type) => changeFilter({ type })}
          chips={[
            { value: "all", label: "All" },
            { value: "customer", label: "Customers" },
            { value: "vendor", label: "Vendors" },
          ]}
        />
        <span className="h-5 w-px bg-border" aria-hidden="true" />
        <FilterChips<WaFilter>
          label="WhatsApp"
          value={filter.wa}
          onChange={(wa) => changeFilter({ wa })}
          chips={[
            { value: "any", label: "Any number" },
            { value: "yes", label: "On WhatsApp" },
            { value: "unknown", label: "Not checked" },
            { value: "no", label: "Not on WhatsApp" },
          ]}
        />
        <div className="relative ml-auto w-full sm:w-64">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" strokeWidth={1.8} aria-hidden="true" />
          <input
            type="search"
            value={qInput}
            onChange={(e) => setQInput(e.target.value)}
            placeholder="Search name or number"
            aria-label="Search contacts"
            className="h-9 w-full rounded-md border border-border bg-surface pr-3 pl-9 text-sm placeholder:text-muted focus:border-accent focus:ring-2 focus:ring-accent/20 focus:outline-none"
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 rounded border border-border bg-bg px-3 py-2 text-[13px]">
        {check ? (
          <>
            <Spinner className="size-4" />
            <span className="text-text-2" aria-live="polite">
              Checking numbers on WhatsApp… <span className="num">{check.done.toLocaleString("en")}</span>
              {check.total > 0 && (
                <>
                  {" "}
                  of <span className="num">{check.total.toLocaleString("en")}</span>
                </>
              )}
            </span>
            <Button size="sm" variant="ghost" className="ml-auto" onClick={() => (stopCheck.current = true)}>
              Stop
            </Button>
          </>
        ) : (
          <>
            <span className="text-text-2">Only numbers on WhatsApp get the message. Check them first to see who will.</span>
            <Button size="sm" className="ml-auto" onClick={checkAll}>
              Check numbers on WhatsApp
            </Button>
          </>
        )}
      </div>

      {(selected.size > 0 || allMatching) && (
        <div className="flex flex-wrap items-center gap-2 rounded border border-accent/30 bg-accent-soft px-3 py-2 text-[13px] text-ink" role="status">
          {allMatching ? (
            <span>
              All <span className="num font-semibold">{total.toLocaleString("en")}</span> contacts matching this view are chosen (those without a mobile
              number are left out).
            </span>
          ) : (
            <span>
              <span className="num font-semibold">{selected.size.toLocaleString("en")}</span> chosen.
              {pageAll && total > pageIds.length && (
                <button type="button" className="ml-2 font-medium text-accent hover:underline" onClick={() => setAllMatching(true)}>
                  Choose all {total.toLocaleString("en")} in this view
                </button>
              )}
            </span>
          )}
          <button type="button" className="ml-auto font-medium text-accent hover:underline" onClick={clear}>
            Clear
          </button>
        </div>
      )}

      {listError ? (
        <Alert tone="bad" action={<Button size="sm" onClick={() => setReload((n) => n + 1)}>Retry</Button>}>
          {listError}
        </Alert>
      ) : !data ? (
        <div className="flex justify-center py-10">
          <Spinner className="size-6" />
        </div>
      ) : !items.length ? (
        <p className="rounded border border-dashed border-border px-4 py-8 text-center text-sm text-muted">
          {syncing ? "Loading contacts from Zoho Books…" : "No contacts match this view."}
        </p>
      ) : (
        <div className="overflow-x-auto rounded border border-border">
          <table className="w-full text-sm">
            <thead className="bg-bg text-left text-[12px] font-medium tracking-wide text-muted uppercase">
              <tr>
                <th className="w-10 px-3 py-2">
                  <input
                    type="checkbox"
                    aria-label="Choose everyone on this page"
                    checked={allMatching || pageAll}
                    disabled={allMatching || !pageIds.length}
                    onChange={togglePage}
                    className="size-4 accent-[var(--color-accent)]"
                  />
                </th>
                <th className="px-3 py-2">Name</th>
                <th className="px-3 py-2">Type</th>
                <th className="px-3 py-2">Mobile</th>
                <th className="px-3 py-2">WhatsApp</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-divider">
              {items.map((c) => {
                const can = usable(c);
                return (
                  <tr key={c.id} className={cn(!can && "text-muted")}>
                    <td className="px-3 py-2">
                      <input
                        type="checkbox"
                        aria-label={`Choose ${c.name}`}
                        checked={allMatching ? can : selected.has(c.id)}
                        disabled={allMatching || !can}
                        onChange={() => toggle(c.id)}
                        className="size-4 accent-[var(--color-accent)]"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <span className="block font-medium text-ink">{c.name}</span>
                      {c.companyName && c.companyName !== c.name && <span className="block text-[12px] text-muted">{c.companyName}</span>}
                    </td>
                    <td className="px-3 py-2 text-text-2">{c.type === "customer" ? "Customer" : "Vendor"}</td>
                    <td className="num px-3 py-2">{c.phoneStatus === "missing" ? <span className="text-muted">No mobile</span> : c.phone}</td>
                    <td className="px-3 py-2">
                      {c.optedOut ? (
                        <StatusBadge tone="draft">Replied STOP</StatusBadge>
                      ) : c.phoneStatus === "invalid" ? (
                        <StatusBadge tone="warn">Invalid number</StatusBadge>
                      ) : c.onWhatsApp === true ? (
                        <StatusBadge tone="ok">On WhatsApp</StatusBadge>
                      ) : c.onWhatsApp === false ? (
                        <StatusBadge tone="bad">Not on WhatsApp</StatusBadge>
                      ) : c.phoneStatus === "ok" ? (
                        <span className="text-[12px] text-muted">Not checked</span>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {total > PAGE_SIZE && (
        <div className="flex items-center justify-end gap-2 text-[13px] text-text-2">
          <span className="num">
            {from.toLocaleString("en")}–{to.toLocaleString("en")} of {total.toLocaleString("en")}
          </span>
          <IconButton label="Previous page" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="size-8">
            <ChevronLeft className="size-4" strokeWidth={1.8} />
          </IconButton>
          <IconButton label="Next page" disabled={to >= total} onClick={() => setPage((p) => p + 1)} className="size-8">
            <ChevronRight className="size-4" strokeWidth={1.8} />
          </IconButton>
        </div>
      )}
    </div>
  );
}
