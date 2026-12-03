"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { isSafeHttpUrl } from "@/lib/safe-url";

const EMPTY = { company: "", role: "", url: "", location: "", notes: "" };
type Form = typeof EMPTY;

/** Inline form to share a role with the community. It lands in Discover with a "Shared by" badge. */
export function ShareJobForm({
  onShare,
  onClose,
}: {
  onShare: (data: Form) => Promise<void>;
  onClose: () => void;
}) {
  const [form, setForm] = useState<Form>(EMPTY);
  const [touched, setTouched] = useState<Partial<Record<keyof Form, boolean>>>({});
  const [saving, setSaving] = useState(false);

  const errors: Partial<Record<keyof Form, string>> = {};
  if (!form.company.trim()) errors.company = "Add the company name.";
  if (!form.role.trim()) errors.role = "Add the role title.";
  if (!form.url.trim()) errors.url = "Add the link people should apply through.";
  else if (!isSafeHttpUrl(form.url)) errors.url = "Use a full link starting with https://";

  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const blur = (k: keyof Form) => () => setTouched((t) => ({ ...t, [k]: true }));
  const show = (k: keyof Form) => (touched[k] ? errors[k] : undefined);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (Object.keys(errors).length) {
      setTouched({ company: true, role: true, url: true });
      return;
    }
    setSaving(true);
    try {
      await onShare({ ...form, company: form.company.trim(), role: form.role.trim(), url: form.url.trim() });
      onClose();
    } catch (err) {
      toast.error(`Couldn't share that job — ${(err as Error).message}. Try again.`);
    } finally {
      setSaving(false);
    }
  }

  const field = (k: keyof Form, label: string, placeholder: string, required = false) => (
    <div className="fg">
      <Label htmlFor={`share-${k}`}>
        {label}
        {required && <span aria-hidden> *</span>}
      </Label>
      <Input
        id={`share-${k}`}
        placeholder={placeholder}
        value={form[k]}
        onChange={set(k)}
        onBlur={blur(k)}
        aria-invalid={!!show(k)}
        aria-describedby={show(k) ? `share-${k}-err` : undefined}
        required={required}
      />
      {show(k) && (
        <p id={`share-${k}-err`} className="dv-field-error">
          {show(k)}
        </p>
      )}
    </div>
  );

  return (
    <form onSubmit={submit} className="job-share-form" aria-label="Share a job with your community" noValidate>
      <div className="job-share-form-grid">
        {field("company", "Company", "Google", true)}
        {field("role", "Role", "Software Engineer", true)}
        {field("url", "Apply link", "https://careers.google.com/…", true)}
        {field("location", "Location", "Remote / New York, NY")}
      </div>
      <div className="mt-2">{field("notes", "Notes", "e.g. new grad friendly, referral available…")}</div>
      <div className="mt-3 flex gap-2">
        <Button type="submit" size="sm" className="rounded-full" disabled={saving}>
          {saving ? "Sharing…" : "Share job"}
        </Button>
        <Button type="button" variant="outline" size="sm" className="rounded-full" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
