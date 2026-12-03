"use client";

import { useState } from "react";
import { Eye } from "lucide-react";
import { useT } from "@/components/providers/locale-provider";
import { isPreviewableMime } from "@/lib/recruitment/config";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

/**
 * The "View" button next to one applicant document, and the dialog it opens. Applicant files are DATA from a
 * stranger, never trusted content: an image (jpeg/png) previews in a plain <img>, a PDF in an <iframe> served
 * exactly the way the employee-document viewer serves files (see inlineDocumentHeaders). A Word file shows no
 * preview at all, only a short note. The route itself also refuses to serve anything not previewable inline,
 * even if asked directly; see route.ts.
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

  if (!isPreviewableMime(mimeType)) return <span className="text-xs text-muted-foreground">{t.previewNotAvailable}</span>;

  const viewUrl = `/api/applications/${applicationId}/documents/${documentId}?view=1`;
  const isPdf = mimeType.toLowerCase() === "application/pdf";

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
          {/* the same two renderings the employee-document viewer (FilePreview) uses */}
          {isPdf ? (
            <div className="overflow-hidden rounded-lg border border-border bg-muted/30">
              <iframe src={viewUrl} title={fileName} className="h-[calc(90vh-14rem)] min-h-64 w-full" />
            </div>
          ) : (
            /* eslint-disable-next-line @next/next/no-img-element -- a stranger's file is never run through next/image's optimizer */
            <img src={viewUrl} alt={fileName} className="max-h-[70vh] w-full rounded-md border border-border object-contain" />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
