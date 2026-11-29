/** What to show as an application's job: the listed job's title, or what the applicant typed under "another job". */
export function applicationJobLabel(
  a: { jobOpening: { title: string } | null; otherJobTitle: string | null },
  otherTag: string,
): string {
  return a.jobOpening?.title ?? `${a.otherJobTitle ?? "—"} (${otherTag})`;
}
