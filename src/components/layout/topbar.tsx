"use client";

import { useRef, useState } from "react";
import { Camera, KeyRound, LogOut, Menu } from "lucide-react";
import { toast } from "sonner";
import { User } from "@/lib/types";
import { roleLabel, displayUserName } from "@/lib/i18n/labels";
import { APP_TIME_ZONE, intlLocale } from "@/lib/i18n/format";
import { useLocale, useT } from "@/components/providers/locale-provider";
import { NotificationBell } from "@/components/layout/notification-bell";
import { ChangePasswordDialog } from "@/components/layout/change-password-dialog";
import { LanguageSwitcher } from "@/components/shared/language-switcher";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { USER_PHOTO_ACCEPT_ATTR, accountPhotoUrl, canUploadOwnPhoto } from "@/lib/user-photo";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { logoutAction } from "@/lib/actions/auth";

/** Today's date in Egypt — not by the clock of the device showing the page. */
function formatToday(locale: "ar" | "en") {
  return new Intl.DateTimeFormat(intlLocale(locale), {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: APP_TIME_ZONE,
  }).format(new Date());
}

export function Topbar({ user, onMenuClick }: { user: User; onMenuClick?: () => void }) {
  const t = useT();
  const locale = useLocale();
  const name = displayUserName(user, t);
  const [passwordOpen, setPasswordOpen] = useState(false);
  // the picture beside the name: the account's photo, or the linked employee's (404 = none, the initial is shown)
  const [photoVersion, setPhotoVersion] = useState(0);
  const fileInput = useRef<HTMLInputElement>(null);

  async function uploadPhoto(file: File) {
    const body = new FormData();
    body.set("file", file);
    const res = await fetch("/api/me/photo", { method: "POST", body }).catch(() => null);
    if (res?.ok) {
      setPhotoVersion(Date.now());
      toast.success(t.topbar.photoSaved);
      return;
    }
    const error = res ? ((await res.json().catch(() => ({}))) as { error?: string }).error : undefined;
    toast.error(error === "type" ? t.topbar.photoErrType : error === "size" ? t.topbar.photoErrSize : t.topbar.photoErrFailed);
  }

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-border bg-background/95 px-4 backdrop-blur sm:px-6">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="icon" className="lg:hidden" onClick={onMenuClick}>
          <Menu className="h-5 w-5" />
        </Button>
        <div className="hidden flex-col sm:flex">
          <span className="text-sm font-semibold text-foreground">{formatToday(locale)}</span>
          <span className="text-xs text-muted-foreground">{t.topbar.todayLabel}</span>
        </div>
      </div>

      <div className="flex items-center gap-2 sm:gap-3">
        <LanguageSwitcher />

        <NotificationBell />

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button className="flex items-center gap-2 rounded-full pe-1 ps-1.5 outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">
              <div className="hidden flex-col text-end sm:flex">
                <span className="text-sm font-semibold leading-tight">{name}</span>
                <span className="text-xs text-muted-foreground leading-tight">{roleLabel(user.role, t)}</span>
              </div>
              <Avatar key={user.id}>
                <AvatarImage key={photoVersion} src={accountPhotoUrl(user.id, photoVersion)} alt="" className="object-cover" />
                <AvatarFallback>{name.slice(0, 1)}</AvatarFallback>
              </Avatar>
            </button>
          </DropdownMenuTrigger>
          {/* focus is not put back on the name when the menu closes: the browser drew a ring around it that stayed there */}
          <DropdownMenuContent align="end" onCloseAutoFocus={(e) => e.preventDefault()}>
            <DropdownMenuLabel>{name}</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem className="gap-2" onSelect={() => setPasswordOpen(true)}>
              <KeyRound className="h-4 w-4" />
              {t.users.changePassword}
            </DropdownMenuItem>
            {canUploadOwnPhoto(user) && (
              <DropdownMenuItem className="gap-2" onSelect={() => fileInput.current?.click()}>
                <Camera className="h-4 w-4" />
                {t.topbar.uploadPhoto}
              </DropdownMenuItem>
            )}
            <DropdownMenuItem
              className="gap-2 text-destructive"
              onClick={() => {
                void logoutAction();
              }}
            >
              <LogOut className="h-4 w-4" />
              {t.topbar.logout}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <ChangePasswordDialog open={passwordOpen} onOpenChange={setPasswordOpen} />
        {canUploadOwnPhoto(user) && (
          <input
            ref={fileInput}
            type="file"
            accept={USER_PHOTO_ACCEPT_ATTR}
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void uploadPhoto(file);
            }}
          />
        )}
      </div>
    </header>
  );
}
