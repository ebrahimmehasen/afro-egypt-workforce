import { appendFile, mkdir } from "node:fs/promises";
import path from "node:path";
import type { DraftFailure, DraftResult } from "@/lib/case-proof/ai-draft";

// Server-only. A written record of every time the AI could not describe a case's photos, and of every press of "try again",
// so whoever maintains the server can read what went wrong and when. It only RECORDS: nothing here repairs, restarts or
// signs in to anything. One JSON object per line; no photo, no description, no employee or user name, no secret.
// It sits under storage/uploads because that folder is private, outside git, and survives a deploy.

export const AI_INCIDENTS_FILE = path.join(process.cwd(), "storage", "uploads", "ai-incidents", "incidents.jsonl");

export type AiTrigger = "upload" | "photos" | "retry";

/** What each failure means and the first thing to check. A starting point for a person, never something the app acts on. */
export const AI_FAILURE_NOTES: Record<DraftFailure, { cause: string; suggestedFix: string }> = {
  auth: { cause: "The service refused the sign-in: its Claude account is signed out, or the app's bridge secret does not match.", suggestedFix: "Check `claude auth status` with the service's CLAUDE_CONFIG_DIR; if signed out, the owner signs in again." },
  not_configured: { cause: "The app has no ASSISTANT_BRIDGE_SECRET.", suggestedFix: "Check the app's environment settings after the last deploy." },
  unavailable: { cause: "The assistant service is down, older than the app, or its CLI reported an error.", suggestedFix: "Check the AfroEgyptAssistant service, GET /health, and its log." },
  timeout: { cause: "No answer within the app's time limit.", suggestedFix: "Check the internet connection, and the size and number of photos." },
  rate_limited: { cause: "The Claude account reached its usage limit.", suggestedFix: "Wait for the limit to reset, or review the plan." },
  busy: { cause: "Too many requests were already running.", suggestedFix: "Try again in a minute; if it repeats, look for a request that hangs." },
  bad_response: { cause: "The assistant answered with nothing usable.", suggestedFix: "Try again; if it repeats, test with another photo." },
};

/** Never throws: failing to write the record must not fail the case. A success is recorded only for a retry (it shows when it recovered). */
export async function recordAiOutcome(trigger: AiTrigger, caseId: string, result: DraftResult, file = AI_INCIDENTS_FILE): Promise<void> {
  if (result.ok && trigger !== "retry") return;
  // the test suite fails on purpose, many times: it must never fill the real record
  if (process.env.VITEST && file === AI_INCIDENTS_FILE) return;
  const entry = {
    at: new Date().toISOString(),
    trigger,
    caseId,
    ok: result.ok,
    ...(result.ok ? {} : { reason: result.reason, detail: result.detail, ...AI_FAILURE_NOTES[result.reason] }),
  };
  try {
    await mkdir(path.dirname(file), { recursive: true });
    await appendFile(file, `${JSON.stringify(entry)}\n`, "utf8");
  } catch (e) {
    console.error(`ai-incidents: could not write the record (${e instanceof Error ? e.message : e})`);
  }
}
