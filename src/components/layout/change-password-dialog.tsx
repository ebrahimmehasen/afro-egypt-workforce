"use client";

import { useFormStatus } from "react-dom";
import { useActionState } from "react";
import { changeOwnPassword } from "@/lib/actions/account";
import { useActionFeedback, keepFilledFields } from "@/hooks/use-action-feedback";
import { useT } from "@/components/providers/locale-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";

function SubmitButton() {
  const { pending } = useFormStatus();
  const t = useT();
  return <Button type="submit" disabled={pending}>{pending ? t.common.saving : t.users.changePassword}</Button>;
}

/** The signed-in user changes their own password (any role, admin included). Opened from the account menu. */
export function ChangePasswordDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const t = useT();
  const [state, formAction] = useActionState(changeOwnPassword, {});
  useActionFeedback(state, () => onOpenChange(false));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t.users.changePassword}</DialogTitle>
        </DialogHeader>
        <form action={formAction} ref={keepFilledFields} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="cp-current">{t.users.currentPassword}</Label>
            <Input id="cp-current" name="currentPassword" type="password" dir="ltr" autoComplete="current-password" required />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="cp-new">{t.users.newPassword}</Label>
            <Input id="cp-new" name="newPassword" type="password" dir="ltr" autoComplete="new-password" minLength={8} required />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="cp-confirm">{t.users.confirmPassword}</Label>
            <Input id="cp-confirm" name="confirmPassword" type="password" dir="ltr" autoComplete="new-password" minLength={8} required />
          </div>
          <DialogFooter>
            <SubmitButton />
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
