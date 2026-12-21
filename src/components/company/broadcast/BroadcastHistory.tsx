"use client";

import { Ban, ChevronLeft, ChevronRight, FileSpreadsheet, Pause, Play, Users } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ApiError, api } from "@/lib/api";
import {
  RECIPIENT_UI,
  SKIP_UI,
  STATUS_UI,
  WAIT_UI,
  type Broadcast,
  type Paged,
  type Recipient,
  type RecipientStatus,
} from "@/lib/broadcast";
import { formatDateTime, formatRelative } from "@/lib/format";
import { Alert } from "@/components/ui/Alert";
import { Button, IconButton } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { FilterChips } from "@/components/ui/FilterChips";
import { Modal } from "@/components/ui/Modal";
import { Spinner } from "@/components/ui/Spinner";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { useToast } from "@/components/ui/Toast";
import { handleCompanyAuthError } from "../CompanyContext";

const POLL_MS = 15_000;
const PAGE_SIZE = 50;

const done = (c: Broadcast["counts"]) => c.sent + c.delivered + c.read;

/** Past and running broadcasts: progress, and pause / resume / cancel. */
export function BroadcastHistory({ reload, onNew }: { reload: number; onNew: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const [list, setList] = useState<Broadcast[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [bump, setBump] = useState(0);
  const [open, setOpen] = useState<Broadcast | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [cancel, setCancel] = useState<Broadcast | null>(null);

  const running = list?.some((b) => b.status === "sending") ?? false;
  useEffect(() => {
    let alive = true;
    const read = () =>
      api<{ broadcasts: Broadcast[] }>("/app/broadcasts")
        .then((r) => {
          if (!alive) return;
          setError(null);
          setList(r.broadcasts);
          setOpen((o) => (o ? (r.broadcasts.find((b) => b.id === o.id) ?? o) : o));
        })
        .catch((err) => {
          if (alive && !handleCompanyAuthError(err, router)) setError(err instanceof ApiError ? err.message : "Couldn't load your broadcasts.");
        });
    void read();
    if (!running) return () => void (alive = false);
    const t = setInterval(read, POLL_MS);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [router, reload, bump, running]);

  const act = async (b: Broadcast, what: "pause" | "resume" | "cancel") => {
    setBusy(b.id);
    try {
      const r = await api<{ broadcast: Broadcast }>(`/app/broadcasts/${b.id}/${what}`, { body: {} });
      setList((xs) => xs?.map((x) => (x.id === b.id ? r.broadcast : x)) ?? xs);
      setOpen((o) => (o?.id === b.id ? r.broadcast : o));
      toast.show(what === "pause" ? "Broadcast paused." : what === "resume" ? "Broadcast resumed." : "Broadcast cancelled.");
    } catch (err) {
      if (!handleCompanyAuthError(err, router)) toast.show(err instanceof ApiError ? err.message : "Couldn't change the broadcast.", { tone: "error" });
      setBump((n) => n + 1);
    } finally {
      setBusy(null);
      setCancel(null);
    }
  };

  if (error && !list) {
    return (
      <Alert tone="bad" action={<Button size="sm" onClick={() => setBump((n) => n + 1)}>Retry</Button>}>
        {error}
      </Alert>
    );
  }
  if (!list) {
    return (
      <div className="flex justify-center py-10">
        <Spinner className="size-6" />
      </div>
    );
  }
  if (!list.length) {
    return <EmptyState title="No broadcasts yet" description="Broadcasts you send appear here with their progress." action={<Button variant="primary" onClick={onNew}>New broadcast</Button>} />;
  }

  return (
    <>
      <ul className="flex flex-col gap-3">
        {list.map((b) => (
          <li key={b.id}>
            <BroadcastRow b={b} busy={busy === b.id} onOpen={() => setOpen(b)} onAct={(w) => (w === "cancel" ? setCancel(b) : act(b, w))} />
          </li>
        ))}
      </ul>

      {open && <Details b={open} onClose={() => setOpen(null)} />}

      <ConfirmDialog
        open={Boolean(cancel)}
        title="Cancel this broadcast?"
        confirmLabel="Cancel broadcast"
        danger
        loading={Boolean(cancel && busy === cancel.id)}
        onConfirm={() => cancel && act(cancel, "cancel")}
        onCancel={() => setCancel(null)}
      >
        The {cancel?.counts.pending.toLocaleString("en")} numbers still waiting won&apos;t get it. Messages already sent stay sent. This can&apos;t be undone.
      </ConfirmDialog>
    </>
  );
}

function BroadcastRow({ b, busy, onOpen, onAct }: { b: Broadcast; busy: boolean; onOpen: () => void; onAct: (w: "pause" | "resume" | "cancel") => void }) {
  const ui = STATUS_UI[b.status];
  const sent = done(b.counts);
  const pct = b.counts.total ? Math.round(((sent + b.counts.failed + b.counts.skipped) / b.counts.total) * 100) : 0;
  const Icon = b.source === "excel" ? FileSpreadsheet : Users;
  return (
    <div className="rounded-card border border-border bg-surface p-4 shadow-card">
      <div className="flex flex-wrap items-start gap-3">
        <Icon className="mt-0.5 size-5 shrink-0 text-muted" strokeWidth={1.6} aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <button type="button" onClick={onOpen} className="block max-w-full truncate text-left text-sm font-semibold text-ink hover:text-accent hover:underline">
            {b.name}
          </button>
          <p className="text-[12px] text-muted">
            {b.source === "excel" ? "Excel file" : "Zoho Books contacts"} · {formatDateTime(b.createdAt)}
            {b.files > 0 && ` · ${b.files} ${b.files === 1 ? "file" : "files"}`}
          </p>
        </div>
        <StatusBadge tone={ui.tone}>{ui.label}</StatusBadge>
        <div className="flex gap-1.5">
          {b.status === "sending" && (
            <Button size="sm" icon={<Pause className="size-4" strokeWidth={1.8} />} loading={busy} onClick={() => onAct("pause")}>
              Pause
            </Button>
          )}
          {b.status === "paused" && (
            <Button size="sm" variant="primary" icon={<Play className="size-4" strokeWidth={1.8} />} loading={busy} onClick={() => onAct("resume")}>
              Resume
            </Button>
          )}
          {(b.status === "sending" || b.status === "paused") && (
            <Button size="sm" variant="dangerGhost" icon={<Ban className="size-4" strokeWidth={1.8} />} disabled={busy} onClick={() => onAct("cancel")}>
              Cancel
            </Button>
          )}
        </div>
      </div>

      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-divider" role="progressbar" aria-label={`${b.name} progress`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
        <div className="h-full bg-accent transition-[width]" style={{ width: `${pct}%` }} />
      </div>
      <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-text-2">
        <span>
          <span className="num font-medium text-ink">{sent.toLocaleString("en")}</span> of <span className="num">{b.counts.total.toLocaleString("en")}</span> sent
        </span>
        {b.counts.read + b.counts.delivered > 0 && <span className="num">{(b.counts.delivered + b.counts.read).toLocaleString("en")} delivered</span>}
        {b.counts.failed > 0 && <span className="num text-bad">{b.counts.failed.toLocaleString("en")} failed</span>}
        {b.counts.skipped > 0 && <span className="num">{b.counts.skipped.toLocaleString("en")} skipped</span>}
        {b.status === "sending" && b.waitReason && (
          <span className="text-muted">
            {WAIT_UI[b.waitReason]}
            {b.nextAt && ` · next ${formatRelative(b.nextAt)}`}
          </span>
        )}
      </p>
      {b.status === "paused" && b.pauseReason && (
        <Alert tone="warn" className="mt-3">
          {b.pauseReason}
        </Alert>
      )}
    </div>
  );
}

type RFilter = "all" | RecipientStatus;

function Details({ b, onClose }: { b: Broadcast; onClose: () => void }) {
  const router = useRouter();
  const [filter, setFilter] = useState<RFilter>("all");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Paged<Recipient> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const stamp = `${b.counts.pending}|${b.counts.sent}|${b.counts.delivered}|${b.counts.read}|${b.counts.failed}|${b.counts.skipped}`;

  useEffect(() => {
    let alive = true;
    const p = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
    if (filter !== "all") p.set("status", filter);
    api<Paged<Recipient>>(`/app/broadcasts/${b.id}/recipients?${p}`)
      .then((r) => {
        if (!alive) return;
        setError(null);
        setData(r);
      })
      .catch((err) => {
        if (alive && !handleCompanyAuthError(err, router)) setError(err instanceof ApiError ? err.message : "Couldn't load the numbers.");
      });
    return () => void (alive = false);
  }, [b.id, filter, page, stamp, router]);

  const total = data?.total ?? 0;
  const to = Math.min(total, page * PAGE_SIZE);

  return (
    <Modal open onClose={onClose} title={b.name} description={`${STATUS_UI[b.status].label} · started ${formatDateTime(b.createdAt)}`} size="lg">
      <div className="flex flex-col gap-4">
        <div className="rounded border border-border bg-bg px-3 py-2.5 text-[13px] whitespace-pre-wrap text-text-2">{b.body}</div>
        <FilterChips<RFilter>
          label="Show numbers"
          value={filter}
          onChange={(f) => {
            setFilter(f);
            setPage(1);
          }}
          chips={[
            { value: "all", label: "All", count: b.counts.total },
            { value: "pending", label: "Waiting", count: b.counts.pending },
            { value: "sent", label: "Sent", count: b.counts.sent },
            { value: "delivered", label: "Delivered", count: b.counts.delivered },
            { value: "read", label: "Read", count: b.counts.read },
            { value: "failed", label: "Failed", count: b.counts.failed },
            { value: "skipped", label: "Skipped", count: b.counts.skipped },
          ]}
        />
        {error ? (
          <Alert tone="bad">{error}</Alert>
        ) : !data ? (
          <div className="flex justify-center py-8">
            <Spinner className="size-6" />
          </div>
        ) : !data.items.length ? (
          <p className="py-6 text-center text-sm text-muted">No numbers here.</p>
        ) : (
          <div className="overflow-x-auto rounded border border-border">
            <table className="w-full text-sm">
              <thead className="bg-bg text-left text-[12px] font-medium tracking-wide text-muted uppercase">
                <tr>
                  <th className="px-3 py-2">Mobile</th>
                  <th className="px-3 py-2">Name</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2">Sent</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-divider">
                {data.items.map((r) => (
                  <tr key={r.phone}>
                    <td className="num px-3 py-2">{r.phone}</td>
                    <td className="px-3 py-2 text-text-2">{r.name ?? "—"}</td>
                    <td className="px-3 py-2">
                      <StatusBadge tone={RECIPIENT_UI[r.status].tone}>{RECIPIENT_UI[r.status].label}</StatusBadge>
                      {(r.skipReason || r.error) && (
                        <span className="mt-0.5 block text-[12px] text-muted">{r.skipReason ? (SKIP_UI[r.skipReason] ?? r.skipReason) : r.error}</span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-[12px] text-muted">{r.sentAt ? formatDateTime(r.sentAt) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {total > PAGE_SIZE && (
          <div className="flex items-center justify-end gap-2 text-[13px] text-text-2">
            <span className="num">
              {((page - 1) * PAGE_SIZE + 1).toLocaleString("en")}–{to.toLocaleString("en")} of {total.toLocaleString("en")}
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
    </Modal>
  );
}
