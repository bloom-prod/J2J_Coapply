import { buildTodayQueue, summarizePipeline, type PipelineApp, type QueueItem } from "@/lib/core/pipeline";

/**
 * Daily digest email (follow-up nudger + ghost detector, delivered by mail).
 * Pure: builds subject/text/html from one person's applications. The ghost
 * detector only *suggests* Ghosted — it never changes a status itself.
 */

export interface Digest {
  subject: string;
  text: string;
  html: string;
  items: QueueItem[];
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const LABEL: Record<QueueItem["kind"], string> = {
  follow_up_due: "Follow up",
  interview_prep: "Prep",
  nudge: "Nudge",
  maybe_ghosted: "Gone quiet",
  wishlist: "Apply or let go",
};

export function buildDigest(name: string, apps: PipelineApp[], today: string, origin: string, hot: { company: string; role: string }[] = []): Digest | null {
  const items = buildTodayQueue(apps, today).slice(0, 8);
  if (items.length === 0 && hot.length === 0) return null;
  const s = summarizePipeline(apps, today);
  const first = (name || "there").split(" ")[0];
  const due = items.filter((i) => i.kind === "follow_up_due").length;
  const subject = due
    ? `${due} follow-up${due === 1 ? "" : "s"} due today`
    : items.length
      ? `${items.length} thing${items.length === 1 ? "" : "s"} for your job search today`
      : "New roles your community is applying to";

  const link = (id: string) => `${origin}/today?app=${encodeURIComponent(id)}`;
  const text = [
    `Hi ${first},`,
    "",
    items.length ? "Next up:" : "",
    ...items.map((i) => `• [${LABEL[i.kind]}] ${i.company} — ${i.role}: ${i.reason}${i.suggestStatus ? ` (suggest: mark ${i.suggestStatus})` : ""}\n  ${link(i.appId)}`),
    "",
    hot.length ? "Hot in your community:" : "",
    ...hot.slice(0, 4).map((h) => `• ${h.company} — ${h.role}`),
    "",
    `This week: ${s.appliedLast7Days} applied · ${s.active} active · ${s.interviewsInFlight} in interviews.`,
    `Open Today: ${origin}/today`,
    "",
    `Turn this email off in Settings: ${origin}/settings`,
  ]
    .filter((l, idx, arr) => !(l === "" && arr[idx - 1] === ""))
    .join("\n");

  const row = (i: QueueItem) =>
    `<tr><td style="padding:10px 0;border-top:1px solid #eee"><div style="font-size:11px;font-weight:700;text-transform:uppercase;color:#8a7f76">${esc(LABEL[i.kind])}</div><a href="${esc(link(i.appId))}" style="font-size:15px;font-weight:600;color:#2a1f2d;text-decoration:none">${esc(i.company)}</a> <span style="color:#6b6058">· ${esc(i.role)}</span><div style="font-size:13px;color:#6b6058">${esc(i.reason)}</div></td></tr>`;
  const html = `<div style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;max-width:560px;margin:0 auto;color:#2a1f2d">
<p style="font-size:16px">Hi ${esc(first)},</p>
${items.length ? `<h2 style="font-size:14px;margin:16px 0 4px">Next up</h2><table style="width:100%;border-collapse:collapse">${items.map(row).join("")}</table>` : ""}
${hot.length ? `<h2 style="font-size:14px;margin:20px 0 4px">Hot in your community</h2><ul style="padding-left:18px;color:#6b6058;font-size:14px">${hot.slice(0, 4).map((h) => `<li><strong style="color:#2a1f2d">${esc(h.company)}</strong> · ${esc(h.role)}</li>`).join("")}</ul>` : ""}
<p style="font-size:13px;color:#6b6058">This week: ${s.appliedLast7Days} applied · ${s.active} active · ${s.interviewsInFlight} in interviews.</p>
<p><a href="${esc(origin)}/today" style="display:inline-block;background:#B83B6B;color:#fff;padding:10px 16px;border-radius:999px;text-decoration:none;font-weight:600">Open Today</a></p>
<p style="font-size:12px;color:#8a7f76">You get this because you turned on the daily digest. <a href="${esc(origin)}/settings" style="color:#8a7f76">Turn it off</a>.</p>
</div>`;
  return { subject, text, html, items };
}
