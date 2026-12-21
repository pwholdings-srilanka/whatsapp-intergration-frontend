"use client";

import { Send } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ApiError, api } from "@/lib/api";
import {
  BROADCAST_FIELDS,
  MAX_BROADCAST_BODY,
  estimateHours,
  fillBroadcast,
  unknownBroadcastFields,
  type Audience,
  type BroadcastOptions,
  type CreateResult,
} from "@/lib/broadcast";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { AttachFiles, useAttachments } from "../AttachFiles";
import { handleCompanyAuthError, useCompany } from "../CompanyContext";
import { MessageEditor } from "../MessageEditor";
import { WhatsAppPreview } from "../WhatsAppPreview";

const hour = (h: number) => `${((h + 11) % 12) + 1}${h < 12 || h === 24 ? " AM" : " PM"}`;

/** The message, its files and the send step. Sending starts at once, paced (see the limits shown). */
export function Composer({ audience, options, onSent }: { audience: Audience | null; options: BroadcastOptions; onSent: (r: CreateResult) => void }) {
  const router = useRouter();
  const toast = useToast();
  const { status } = useCompany();
  const [name, setName] = useState("");
  const [body, setBody] = useState("");
  const [errors, setErrors] = useState<{ name?: string; body?: string }>({});
  const [confirm, setConfirm] = useState(false);
  const [sending, setSending] = useState(false);
  const att = useAttachments(true);

  const count = audience?.count ?? 0;
  const linked = options.whatsapp !== "not_linked";
  const sender = status.org.senderName || status.company.name;
  const preview = fillBroadcast(body, { name: "Nimal Perera", company_name: sender });
  const extras = att.items.filter((x) => x.state !== "error").map((x) => ({ name: x.name, kind: x.kind }));
  const hours = estimateHours(count, options);
  const days = Math.ceil(count / Math.max(1, options.dailyLimit));

  const validate = () => {
    const e: typeof errors = {};
    if (!name.trim()) e.name = "Give the broadcast a name (only you see it).";
    if (!body.trim()) e.body = "Write the message.";
    else if (body.length > MAX_BROADCAST_BODY) e.body = `Use ${MAX_BROADCAST_BODY.toLocaleString("en")} characters or fewer.`;
    else {
      const bad = unknownBroadcastFields(body);
      if (bad.length) e.body = `A broadcast can't fill ${bad.map((b) => `{${b}}`).join(", ")}. Use {name} or {company_name}.`;
    }
    setErrors(e);
    return !e.name && !e.body;
  };

  const send = async () => {
    if (!audience) return;
    setSending(true);
    try {
      const who =
        audience.source === "excel"
          ? { source: "excel" as const, recipients: audience.recipients }
          : audience.all
            ? { source: "zoho" as const, all: audience.all }
            : { source: "zoho" as const, contactIds: audience.contactIds };
      const r = await api<CreateResult>("/app/broadcasts", {
        body: { ...who, name: name.trim(), body: body.trim(), ...(att.fileIds.length ? { fileIds: att.fileIds } : {}) },
      });
      att.markSent();
      att.clear();
      toast.show(`Broadcast started: ${r.recipients.toLocaleString("en")} numbers.`, { tone: "success" });
      setConfirm(false);
      setName("");
      setBody("");
      setErrors({});
      onSent(r);
    } catch (err) {
      if (handleCompanyAuthError(err, router)) return;
      const msg = err instanceof ApiError ? err.message : "Couldn't start the broadcast.";
      if (err instanceof ApiError && (err.field === "name" || err.field === "body")) setErrors({ [err.field]: msg });
      toast.show(msg, { tone: "error" });
      setConfirm(false);
    } finally {
      setSending(false);
    }
  };

  const blocked = !count ? "Choose who gets the message first." : !linked ? "Link WhatsApp in Settings first." : att.uploading ? "Wait for the files to upload." : att.failed ? "Remove the files that didn't upload." : null;

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="flex flex-col gap-4">
        <Field label="Broadcast name" required hint="Only you see this, in the history." error={errors.name}>
          {(p) => <Input id={p.id} aria-describedby={p.describedBy} invalid={p.invalid} value={name} maxLength={120} onChange={(e) => setName(e.target.value)} placeholder="e.g. New year offer" className="h-9" />}
        </Field>
        <Field label="Message" required hint="{name} becomes each person's name; {company_name} your company's." error={errors.body}>
          {(p) => (
            <MessageEditor
              id={p.id}
              describedBy={p.describedBy}
              invalid={p.invalid}
              value={body}
              onChange={setBody}
              fields={BROADCAST_FIELDS}
              max={MAX_BROADCAST_BODY}
              rows={8}
            />
          )}
        </Field>
        <AttachFiles att={att} recipients={count} noun="broadcast" hint="The first file carries the message as its caption." />
      </div>

      <div className="flex flex-col gap-4">
        <WhatsAppPreview sender={sender} text={preview} filename={null} extras={extras} empty="Your message appears here." />
        <div className="rounded border border-border bg-bg px-4 py-3 text-[13px] text-text-2">
          <p className="font-medium text-ink">How it&apos;s sent</p>
          <ul className="mt-1.5 list-disc space-y-1 pl-4">
            <li>
              {options.batchSize} messages, then a {options.breakMinutes}-minute break; {options.minGapSeconds}–{options.maxGapSeconds} seconds apart.
            </li>
            <li>
              At most {options.dailyLimit} a day (<span className="num">{options.remainingToday}</span> left today), between {hour(options.startHour)} and{" "}
              {hour(options.endHour)}.
            </li>
            <li>Invoices go first. Anyone who replies STOP gets no more broadcasts.</li>
          </ul>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 border-t border-divider pt-4 lg:col-span-2">
        <span className="text-[13px] text-text-2">
          {count ? (
            <>
              To <span className="num font-semibold text-ink">{count.toLocaleString("en")}</span> {count === 1 ? "number" : "numbers"}
              {count > options.dailyLimit ? ` · about ${days} days` : hours > 0 ? ` · about ${hours} ${hours === 1 ? "hour" : "hours"}` : ""}
            </>
          ) : (
            "No one chosen yet."
          )}
        </span>
        {blocked && count > 0 && <span className="text-[13px] text-warn">{blocked}</span>}
        <Button
          variant="primary"
          className="ml-auto"
          icon={<Send className="size-4" strokeWidth={1.8} />}
          disabled={Boolean(blocked)}
          title={blocked ?? undefined}
          onClick={() => validate() && setConfirm(true)}
        >
          Review and send
        </Button>
      </div>

      <Modal
        open={confirm}
        onClose={() => !sending && setConfirm(false)}
        locked={sending}
        title="Send this broadcast?"
        size="sm"
        footer={
          <>
            <Button onClick={() => setConfirm(false)} disabled={sending}>
              Cancel
            </Button>
            <Button variant="primary" loading={sending} onClick={send}>
              Start sending
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3 text-sm text-text-2">
          <p>
            <strong className="font-semibold text-ink">{name.trim()}</strong> goes to <span className="num font-semibold text-ink">{count.toLocaleString("en")}</span>{" "}
            {count === 1 ? "number" : "numbers"}
            {att.fileIds.length > 0 && ` with ${att.fileIds.length} ${att.fileIds.length === 1 ? "file" : "files"}`}, from your WhatsApp
            {status.whatsapp.phone ? ` (${status.whatsapp.phone})` : ""}.
          </p>
          <p>Numbers not on WhatsApp are skipped. You can pause or cancel it any time in History.</p>
          {count > options.remainingToday && (
            <Alert tone="info">
              Only {options.remainingToday} can go today; the rest continue on the following days ({options.dailyLimit} a day).
            </Alert>
          )}
        </div>
      </Modal>
    </div>
  );
}
