import { CheckCheck, FileText, Image as ImageIcon } from "lucide-react";
import { Fragment, type ReactNode } from "react";

/**
 * WhatsApp formatting the way the phone shows it: *bold*, _italic_, ~strike~.
 * Only simple, same-line markers (enough for a preview).
 */
function formatted(text: string, keyPrefix: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(\*[^*\n]+\*|_[^_\n]+_|~[^~\n]+~)/g;
  let last = 0;
  let i = 0;
  for (const m of text.matchAll(re)) {
    if (m.index > last) out.push(<Fragment key={`${keyPrefix}-t${i++}`}>{text.slice(last, m.index)}</Fragment>);
    const inner = m[0].slice(1, -1);
    const k = `${keyPrefix}-f${i++}`;
    if (m[0][0] === "*") out.push(<strong key={k} className="font-semibold">{inner}</strong>);
    else if (m[0][0] === "_") out.push(<em key={k}>{inner}</em>);
    else out.push(<s key={k}>{inner}</s>);
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(<Fragment key={`${keyPrefix}-t${i++}`}>{text.slice(last)}</Fragment>);
  return out;
}

/**
 * Chat-style preview of an invoice message: a document bubble with the caption.
 * Generic styling (not WhatsApp's artwork).
 */
export function WhatsAppPreview({
  sender,
  text,
  filename,
  empty = "Your message appears here.",
  extras = [],
}: {
  sender: string;
  text: string;
  /** The document PDF the text is the caption of. Without it the first extra file carries the text (or none: text only). */
  filename?: string | null;
  empty?: string;
  /** Extra files sent after the message, each as its own bubble. */
  extras?: { name: string; kind: "pdf" | "image" }[];
}) {
  const head = filename ? { name: filename, kind: "pdf" as const } : (extras[0] ?? null);
  const rest = filename ? extras : extras.slice(1);
  return (
    <figure className="mx-auto w-full max-w-[340px] overflow-hidden rounded-[22px] border border-border-strong bg-surface shadow-card" aria-label={`Message preview: ${text || empty}`}>
      <div className="flex items-center gap-2.5 bg-pane-dark px-4 py-3 text-white">
        <span className="flex size-8 items-center justify-center rounded-full bg-white/15 text-sm font-semibold" aria-hidden="true">
          {sender.charAt(0).toUpperCase()}
        </span>
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold">{sender}</span>
          <span className="block text-[11px] text-pane-dark-text/75">on WhatsApp</span>
        </span>
      </div>
      <div className="bg-[#eef1f6] px-3 py-4" aria-hidden="true">
        <div className="max-w-[92%] rounded-lg rounded-tl-none bg-surface p-1.5 shadow-sm">
          {head && (
            <div className="mb-2 flex items-center gap-2.5 rounded-md bg-bg px-3 py-2.5">
              {head.kind === "pdf" ? (
                <FileText className="size-8 shrink-0 text-bad" strokeWidth={1.5} />
              ) : (
                <ImageIcon className="size-8 shrink-0 text-info" strokeWidth={1.5} />
              )}
              <span className="min-w-0">
                <span className="block truncate text-[13px] font-medium text-ink">{head.name}</span>
                <span className="block text-[11px] text-muted">{head.kind === "pdf" ? "PDF" : "Photo"}</span>
              </span>
            </div>
          )}
          <p className="px-1.5 pt-0 pb-1 text-[13.5px] leading-relaxed break-words whitespace-pre-wrap text-ink">
            {text ? (
              text.split("\n").map((line, n) => (
                <Fragment key={n}>
                  {n > 0 && "\n"}
                  {formatted(line, String(n))}
                </Fragment>
              ))
            ) : (
              <span className="text-muted italic">{empty}</span>
            )}
          </p>
          <p className="flex items-center justify-end gap-1 px-1.5 text-[10.5px] text-muted">
            10:24 <CheckCheck className="size-3.5 text-info" strokeWidth={2} />
          </p>
        </div>
        {rest.map((x, i) => (
          <div key={i} className="mt-1.5 max-w-[92%] rounded-lg bg-surface p-1.5 shadow-sm">
            <div className="flex items-center gap-2.5 rounded-md bg-bg px-3 py-2.5">
              {x.kind === "pdf" ? (
                <FileText className="size-8 shrink-0 text-bad" strokeWidth={1.5} />
              ) : (
                <ImageIcon className="size-8 shrink-0 text-info" strokeWidth={1.5} />
              )}
              <span className="min-w-0">
                <span className="block truncate text-[13px] font-medium text-ink">{x.name}</span>
                <span className="block text-[11px] text-muted">{x.kind === "pdf" ? "PDF" : "Photo"}</span>
              </span>
            </div>
          </div>
        ))}
      </div>
    </figure>
  );
}
