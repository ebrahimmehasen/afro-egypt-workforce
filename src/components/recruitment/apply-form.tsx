"use client";

import { useState } from "react";
import { parseNationalId } from "@/lib/national-id";
import { CheckCircle2 } from "lucide-react";
import { useT } from "@/components/providers/locale-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { format } from "@/lib/i18n/format";
import { APPLICATION_ACCEPT_ATTR, HONEYPOT_FIELD, RECRUITMENT_LIMITS as L } from "@/lib/recruitment/config";
import { CV_KEY, OTHER_JOB_KEY, OTHER_JOB_VALUE, type FieldType } from "@/lib/recruitment/form-config";

export interface ApplyFieldView {
  key: string;
  label: string;
  type: FieldType;
  required: boolean;
  options: { value: string; label: string }[];
}
export interface ApplyJobView {
  id: string;
  title: string;
  description: string | null;
  cvRequired: boolean;
  /** Already worded, and only present when HR chose to show the salary. */
  salaryText: string | null;
}

/** How long the form shows "reading your CV" before telling the applicant to carry on by hand. */
export const CV_WAIT_MS = 30_000;

const selectCls = "h-10 w-full rounded-md border border-input bg-background px-3 text-sm";

/**
 * The public application form. It renders exactly the fields the server sent (HR's configuration) and posts them to
 * /api/apply; the server validates against the same configuration, so nothing here is trusted.
 */
export function ApplyForm({ jobs, fields, allowOtherJob = false, cvAi = false }: { jobs: ApplyJobView[]; fields: ApplyFieldView[]; allowOtherJob?: boolean; cvAi?: boolean }) {
  const t = useT();
  const a = t.recruitment.apply;
  const [jobId, setJobId] = useState(jobs[0]?.id ?? (allowOtherJob ? OTHER_JOB_VALUE : ""));
  const cvNeeded = jobs.find((j) => j.id === jobId)?.cvRequired ?? true;
  const [nid, setNid] = useState("");
  // a valid national ID fills the date of birth and the gender (the server derives them again and wins)
  const derived = parseNationalId(nid.trim());
  const [cvStatus, setCvStatus] = useState<"idle" | "reading" | "slow" | "filled" | "manual">("idle");
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const errorText = (code: string) => (a.errors as Record<string, string>)[code] ?? a.errors.generic;

  // CV first: when the switch is on, the chosen CV is read by the assistant and only EMPTY fields are filled. Any failure
  // (switch off, service down, slow, unreadable) leaves the form exactly as it was, to be filled by hand.
  async function onCvChosen(file: File | undefined) {
    if (!cvAi || !file) return;
    setCvStatus("reading");
    // after CV_WAIT_MS the form stops saying "reading" and invites manual entry; the request stays open, and a late
    // answer still fills only fields that are STILL empty (never overwrites what the applicant typed meanwhile)
    const slowTimer = setTimeout(() => setCvStatus((s) => (s === "reading" ? "slow" : s)), CV_WAIT_MS);
    try {
      const fd = new FormData();
      fd.set("__mode", "extract");
      fd.set("file", file);
      const res = await fetch("/api/apply", { method: "POST", body: fd });
      const body = (await res.json().catch(() => ({}))) as { ok?: boolean; fields?: Record<string, string> };
      if (!res.ok || !body.ok || !body.fields) return setCvStatus("manual");
      let filled = 0;
      for (const [key, value] of Object.entries(body.fields)) {
        const el = document.getElementById(`apply-${key}`) as HTMLInputElement | HTMLTextAreaElement | null;
        if (!el || el.value.trim() !== "" || typeof value !== "string") continue;
        const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(el, value);
        el.dispatchEvent(new Event("input", { bubbles: true }));
        filled++;
      }
      setCvStatus(filled > 0 ? "filled" : "manual");
    } catch {
      setCvStatus("manual");
    } finally {
      clearTimeout(slowTimer);
    }
  }

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);
    setFieldErrors({});
    const form = new FormData(event.currentTarget);
    // the same limits the server enforces, so a person hears about a large file before waiting for the upload
    let total = 0;
    for (const f of fields.filter((x) => x.type === "file")) {
      const files = form.getAll(f.key).filter((x): x is File => x instanceof File && x.size > 0);
      total += files.length;
      if (files.some((x) => x.size > L.maxFileBytes)) return setFieldErrors({ [f.key]: "fileSize" });
    }
    if (total > L.maxFiles) return setMessage(errorText("tooManyFiles"));

    setPending(true);
    try {
      const res = await fetch("/api/apply", { method: "POST", body: form });
      const body = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; fields?: Record<string, string> };
      if (res.ok && body.ok) return setDone(true);
      setMessage(errorText(body.error ?? "generic"));
      setFieldErrors(body.fields ?? {});
    } catch {
      setMessage(a.errors.generic);
    } finally {
      setPending(false);
    }
  }

  if (done) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-xl border bg-card p-8 text-center shadow-sm" data-testid="apply-success">
        <CheckCircle2 className="h-10 w-10 text-success" />
        <h2 className="text-lg font-bold">{a.successTitle}</h2>
        <p className="max-w-md text-sm text-muted-foreground">{a.successBody}</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-bold">{a.openJobs}</h2>
        {jobs.length === 0 ? (
          <p className="rounded-lg border bg-card p-4 text-sm text-muted-foreground">{a.noOpenJobs}</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {jobs.map((job) => (
              <div key={job.id} className={`flex flex-col gap-1.5 rounded-lg border bg-card p-4 ${job.id === jobId ? "border-primary ring-1 ring-primary" : ""}`}>
                <h3 className="font-semibold">{job.title}</h3>
                {job.description && <p className="text-sm text-muted-foreground">{job.description}</p>}
                {job.salaryText && <p className="text-sm font-medium">{job.salaryText}</p>}
                <Button type="button" size="sm" variant={job.id === jobId ? "default" : "outline"} className="mt-1 w-fit" onClick={() => setJobId(job.id)}>
                  {a.applyForThis}
                </Button>
              </div>
            ))}
          </div>
        )}
      </section>

      {(jobs.length > 0 || allowOtherJob) && (
        <form onSubmit={onSubmit} className="flex flex-col gap-4 rounded-xl border bg-card p-5 shadow-sm" noValidate>
          {/* the trap: hidden from people, filled by bots. Must stay empty. */}
          <div aria-hidden="true" style={{ position: "absolute", insetInlineStart: 0, top: 0, width: 0, height: 0, overflow: "hidden", opacity: 0, pointerEvents: "none" }}>
            <label>
              {a.leaveEmpty}
              <input type="text" name={HONEYPOT_FIELD} tabIndex={-1} autoComplete="off" defaultValue="" />
            </label>
          </div>

          {[...fields].sort((x, y) => Number(y.key === CV_KEY) - Number(x.key === CV_KEY)).map((f) => {
            const id = `apply-${f.key}`;
            const err = fieldErrors[f.key];
            return (
              <div key={f.key} className="flex flex-col gap-1.5">
                <Label htmlFor={id}>
                  {f.label}
                  {!(f.key === CV_KEY ? cvNeeded : f.required) && <span className="ms-1 text-xs font-normal text-muted-foreground">({a.optional})</span>}
                </Label>
                {f.key === "job" ? (
                  <select id={id} name="job" value={jobId} onChange={(e) => setJobId(e.target.value)} className={selectCls} required>
                    {jobs.map((j) => (
                      <option key={j.id} value={j.id}>{j.title}</option>
                    ))}
                    {allowOtherJob && <option value={OTHER_JOB_VALUE}>{a.otherJobOption}</option>}
                  </select>
                ) : f.type === "longtext" ? (
                  <Textarea id={id} name={f.key} required={f.required} maxLength={L.maxExperience} />
                ) : f.type === "select" ? (
                  <select key={`${f.key}-${derived.ok ? derived.info.gender : "x"}`} id={id} name={f.key} className={selectCls} required={f.required} defaultValue={f.key === "gender" && derived.ok ? derived.info.gender : ""}>
                    <option value="">{a.selectPlaceholder}</option>
                    {f.options.map((o) => (
                      <option key={o.value} value={o.value}>{o.label}</option>
                    ))}
                  </select>
                ) : f.type === "file" ? (
                  <>
                    <Input id={id} name={f.key} type="file" multiple={f.key !== CV_KEY} accept={APPLICATION_ACCEPT_ATTR} required={f.key === CV_KEY ? cvNeeded : f.required} onChange={f.key === CV_KEY ? (e) => void onCvChosen(e.target.files?.[0]) : undefined} />
                    {f.key === CV_KEY && cvAi && cvStatus !== "idle" && (
                      <p className="text-xs text-muted-foreground" data-testid="cv-status" role="status">
                        {cvStatus === "reading" ? a.cvReading : cvStatus === "slow" ? a.cvSlow : cvStatus === "filled" ? a.cvFilled : a.cvManual}
                      </p>
                    )}
                    <p className="text-xs text-muted-foreground">{format(a.fileHint, { size: Math.round(L.maxFileBytes / (1024 * 1024)), count: f.key === CV_KEY ? L.maxCvFiles : L.maxFiles })}</p>
                  </>
                ) : (
                  <Input
                    key={f.key === "birthDate" ? `birthDate-${derived.ok ? derived.info.birthDate : "x"}` : f.key}
                    id={id}
                    name={f.key}
                    defaultValue={f.key === "birthDate" && derived.ok ? derived.info.birthDate : undefined}
                    onChange={f.key === "nationalId" ? (e) => setNid(e.target.value) : undefined}
                    inputMode={f.key === "nationalId" ? "numeric" : undefined}
                    maxLength={f.key === "nationalId" ? L.nationalIdLength : undefined}
                    type={f.type === "number" ? "number" : f.type === "date" ? "date" : f.key === "email" ? "email" : f.key === "phone" ? "tel" : "text"}
                    min={f.type === "number" ? 0 : undefined}
                    dir={f.type === "number" || f.key === "phone" || f.key === "nationalId" || f.key === "email" ? "ltr" : undefined}
                    required={f.required}
                  />
                )}
                {err && <p className="text-xs text-destructive">{errorText(err)}</p>}
                {f.key === "job" && allowOtherJob && jobId === OTHER_JOB_VALUE && (
                  <div className="flex flex-col gap-1.5" data-testid="other-job">
                    <Label htmlFor="apply-otherJobTitle">{a.otherJobLabel}</Label>
                    <Input id="apply-otherJobTitle" name={OTHER_JOB_KEY} required maxLength={L.maxOtherJob} />
                    <p className="text-xs text-muted-foreground">{a.otherJobHint}</p>
                    {fieldErrors[OTHER_JOB_KEY] && <p className="text-xs text-destructive">{errorText(fieldErrors[OTHER_JOB_KEY])}</p>}
                  </div>
                )}
              </div>
            );
          })}

          {message && <p className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive" role="alert">{message}</p>}
          <Button type="submit" disabled={pending} className="w-full sm:w-fit">{pending ? a.sending : a.submit}</Button>
        </form>
      )}
    </div>
  );
}
