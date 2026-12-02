"use client";

import { Icon } from "@/components/ui/icon";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { STATUSES, PRIORITIES, type Job } from "@/lib/types";
import { todayISO, ROLE_CATEGORIES, classifyRole } from "@/lib/job-utils";
import { safeHttpUrl } from "@/lib/safe-url";
import { authHeaders } from "@/lib/client-auth";
import { StatusHistoryDialog } from "./status-history-dialog";

type Form = Record<string, string>;

const EMPTY: Form = {
  company: "",
  role: "",
  roleCategory: "",
  status: "Applied",
  priority: "High",
  location: "",
  date: "",
  salary: "",
  description: "",
  url: "",
  recruiter: "",
  followup: "",
  notes: "",
};

export function ApplicationDialog({
  open,
  onOpenChange,
  job,
  prefill,
  onSave,
  onDelete,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  job: Job | null;
  prefill?: Record<string, string> | null;
  onSave: (id: string | null, data: Form) => void;
  onDelete: (id: string) => void;
}) {
  const [form, setForm] = useState<Form>(EMPTY);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [link, setLink] = useState("");
  const [filling, setFilling] = useState(false);

  useEffect(() => {
    if (!open) return;
    setLink("");
    if (job) {
      setForm({
        company: job.company,
        role: job.role,
        roleCategory: job.roleCategory || classifyRole(job.role),
        status: job.status || "Applied",
        priority: job.priority || "High",
        location: job.location,
        date: job.date,
        salary: job.salary,
        url: job.url,
        recruiter: job.recruiter,
        followup: job.followup,
        notes: job.notes,
        description: job.description || "",
        // Overrides on an existing job, e.g. Discover's Apply flips "Want to Apply" → "Applied".
        ...(prefill ?? {}),
      });
    } else if (prefill) {
      setForm({
        ...EMPTY,
        date: todayISO(),
        ...prefill,
        roleCategory: prefill.roleCategory || classifyRole(prefill.role || ""),
      });
    } else {
      setForm({
        ...EMPTY,
        status: window.matchMedia("(pointer: coarse)").matches ? "Want to Apply" : "Applied",
        date: todayISO(),
      });
    }
  }, [open, job, prefill]);

  // Opened from an Apply action: the status was preset to Applied and differs from what's stored.
  const applying = prefill?.status === "Applied" && (!job || job.status !== "Applied");

  const set = (k: string, v: string) => setForm((f) => ({ ...f, [k]: v }));

  /** Paste a job link → fill the empty fields from the posting (never overwrites what you typed). */
  async function fillFromLink(raw: string) {
    const url = raw.trim();
    if (!/^https?:\/\//i.test(url)) {
      toast.error("Paste the full job link, starting with https://");
      return;
    }
    setFilling(true);
    try {
      const r = await fetch("/api/prefill", { method: "POST", headers: { ...authHeaders(), "Content-Type": "application/json" }, body: JSON.stringify({ url }) });
      const d = await r.json();
      if (!d.ok) throw new Error(d.error);
      const j = d.job as Record<string, string>;
      setForm((f) => {
        const next: Form = { ...f, url: f.url || url };
        for (const k of ["company", "role", "location", "salary", "description"] as const) {
          if (j[k] && !String(f[k] ?? "").trim()) {
            next[k] = j[k];
          }
        }
        if (j.role && !f.roleCategory) next.roleCategory = classifyRole(j.role);
        return next;
      });
      if (j.role || j.company) toast.success(j.role ? `Filled from the posting: ${j.role}` : `Filled what we could for ${j.company}`);
      else toast("Couldn’t find job details on that page — fill in the rest below.");
    } catch (e) {
      setForm((f) => ({ ...f, url: f.url || url }));
      toast.error(e instanceof Error ? e.message : "Couldn't read that link. Fill the form by hand.");
    } finally {
      setFilling(false);
    }
  }

  const setRole = (v: string) =>
    setForm((f) => ({ ...f, role: v, roleCategory: f.roleCategory || classifyRole(v) }));

  function save() {
    if (!form.company.trim()) {
      toast.error("Company name is required 🌸");
      return;
    }
    if (!form.role.trim()) {
      toast.error("Role is required 🌸");
      return;
    }
    const data: Form = {};
    Object.keys(EMPTY).forEach((k) => (data[k] = (form[k] || "").trim()));
    onSave(job ? job.id : null, data);
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle style={{ color: "var(--pink-600)" }}>
            {applying ? `Applied to ${form.company || "this role"}?` : job ? `${job.company} — ${job.role}` : "New application"}
          </DialogTitle>
        </DialogHeader>

        {!job && (
          <div className="prefill-bar">
            <label className="flabel" htmlFor="app-link">
              Have the job link?
            </label>
            <div className="prefill-row">
              <Input
                id="app-link"
                type="url"
                inputMode="url"
                value={link}
                onChange={(e) => setLink(e.target.value)}
                onPaste={(e) => {
                  const text = e.clipboardData.getData("text");
                  if (/^https?:\/\//i.test(text.trim())) {
                    e.preventDefault();
                    setLink(text.trim());
                    void fillFromLink(text);
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void fillFromLink(link);
                  }
                }}
                placeholder="Paste a Greenhouse, Lever or careers-page link"
              />
              <Button type="button" variant="outline" onClick={() => fillFromLink(link)} disabled={filling || !link.trim()}>
                <Icon name={filling ? "loader" : "wand"} className={filling ? "animate-spin" : undefined} /> {filling ? "Reading…" : "Fill"}
              </Button>
            </div>
          </div>
        )}

        <div className="frow">
          <div className="fg">
            <label className="flabel">Company *</label>
            <Input value={form.company} onChange={(e) => set("company", e.target.value)} placeholder="e.g. Google" autoFocus />
          </div>
          <div className="fg">
            <label className="flabel">Role *</label>
            <Input value={form.role} onChange={(e) => setRole(e.target.value)} placeholder="e.g. Software Engineer" />
          </div>
        </div>

        <div className="frow one">
          <div className="fg">
            <label className="flabel">
              Role category
              {form.role && !form.roleCategory && (
                <span style={{ marginLeft: 6, fontSize: 11, color: "var(--text-light)" }}>
                  auto-detected
                </span>
              )}
            </label>
            <Select
              value={form.roleCategory || classifyRole(form.role)}
              onValueChange={(v) => set("roleCategory", v)}
            >
              <SelectTrigger><SelectValue placeholder="Detected from role title" /></SelectTrigger>
              <SelectContent>
                {ROLE_CATEGORIES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="frow">
          <div className="fg">
            <label className="flabel">Status</label>
            <Select value={form.status} onValueChange={(v) => set("status", v)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {STATUSES.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="fg">
            <label className="flabel">Priority</label>
            <Select value={form.priority} onValueChange={(v) => set("priority", v)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {PRIORITIES.map((p) => <SelectItem key={p} value={p}>{p}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="frow">
          <div className="fg">
            <label className="flabel">Location</label>
            <Input value={form.location} onChange={(e) => set("location", e.target.value)} placeholder="e.g. San Francisco / Remote" />
          </div>
          <div className="fg">
            <label className="flabel">Date applied</label>
            <Input type="date" value={form.date} onChange={(e) => set("date", e.target.value)} />
          </div>
        </div>

        <div className="frow">
          <div className="fg">
            <label className="flabel">Salary range</label>
            <Input value={form.salary} onChange={(e) => set("salary", e.target.value)} placeholder="e.g. $120k–$150k" />
          </div>
          <div className="fg">
            <label className="flabel">Job posting URL</label>
            <Input type="url" value={form.url} onChange={(e) => set("url", e.target.value)} placeholder="https://..." />
          </div>
        </div>

        <div className="frow">
          <div className="fg">
            <label className="flabel">Recruiter / contact</label>
            <Input value={form.recruiter} onChange={(e) => set("recruiter", e.target.value)} placeholder="Name, email, or LinkedIn" />
          </div>
          <div className="fg">
            <label className="flabel">Next follow-up date</label>
            <Input type="date" value={form.followup} onChange={(e) => set("followup", e.target.value)} />
          </div>
        </div>

        <div className="frow one">
          <div className="fg">
            <label className="flabel" htmlFor="app-description">
              Job description
            </label>
            <Textarea
              id="app-description"
              rows={4}
              value={form.description}
              onChange={(e) => set("description", e.target.value)}
              placeholder="Paste the posting's description so you have it for interview prep"
            />
          </div>
        </div>

        <div className="frow one">
          <div className="fg">
            <label className="flabel">Notes</label>
            <Textarea value={form.notes} onChange={(e) => set("notes", e.target.value)} placeholder="Interview notes, referral info, next steps..." />
          </div>
        </div>

        <div className="dialog-footer">
          {job && (
            <Button
              variant="outline"
              className="mr-auto border-[#F09595] text-[var(--danger)] hover:bg-[var(--danger-bg)]"
              onClick={() => {
                if (confirm("Remove this application?")) {
                  onDelete(job.id);
                  onOpenChange(false);
                }
              }}
            >
              <Icon name="trash" /> Delete
            </Button>
          )}
          {form.url && (
            <Button
              variant="outline"
              onClick={() => window.open(safeHttpUrl(form.url), "_blank", "noopener,noreferrer")}
            >
              <Icon name="external-link" /> Open link
            </Button>
          )}
          <Button variant="outline" className="ml-auto" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          {job && (
            <Button variant="outline" onClick={() => setHistoryOpen(true)}>
              Update past status
            </Button>
          )}
          <Button onClick={save}>
            {applying ? "Mark as applied" : job ? "Save changes" : "Add application"}
          </Button>
        </div>

        <StatusHistoryDialog
          open={historyOpen}
          onOpenChange={setHistoryOpen}
          job={job}
          onSaved={(status) => {
            if (status) setForm((f) => ({ ...f, status }));
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
