"use client";

import { useState } from "react";
import { Eye } from "lucide-react";
import { useT } from "@/components/providers/locale-provider";
import { isPreviewableMime } from "@/lib/recruitment/config";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

/**
 * The "View" button next to one applicant document, and the dialog it opens. Applicant files are DATA from a
 * stranger, never trusted content: a PDF renders in an iframe with an EMPTY sandbox (no allow-scripts, no
 * allow-same-origin — it may only display itself), an image in a plain <img>. Anything else allow-listed for
 * upload (Word) has no preview at all here, only a short note; the route itself also refuses to serve those
 * inline even if asked directly; see route.ts.
 */
export function ApplicationDocumentViewer({
  applicationId,
  documentId,
  fileName,
  mimeType,
}: {
  applicationId: string;
  documentId: string;
  fileName: string;
  mimeType: string;
}) {
  const t = useT().recruitment.admin;
  const [open, setOpen] = useState(false);
  const previewable = isPreviewableMime(mimeType);

  if (!previewable) return <span className="text-xs text-muted-foreground">{t.previewNotAvailable}</span>;

  const viewUrl = `/api/applications/${applicationId}/documents/${documentId}?view=1`;

  return (
    <>
      <Button size="sm" variant="outline" className="gap-1.5" onClick={() => setOpen(true)}>
        <Eye className="h-3.5 w-3.5" />
        {t.view}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-4xl">
          <DialogHeader>
            <DialogTitle className="truncate pe-8 text-start">{fileName}</DialogTitle>
          </DialogHeader>
          {mimeType.startsWith("image/") ? (
            // eslint-disable-next-line @next/next/no-img-element -- a stranger's file is never run through next/image's optimizer
            <img src={viewUrl} alt={fileName} className="max-h-[70vh] w-full rounded-md border border-border object-contain" />
          ) : (
            <iframe src={viewUrl} title={fileName} sandbox="" className="h-[70vh] w-full rounded-md border border-border" />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
