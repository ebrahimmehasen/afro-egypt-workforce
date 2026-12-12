"use client";

import { useState } from "react";
import { KeyRound, LogOut, Menu } from "lucide-react";
import { User } from "@/lib/types";
import { roleLabel, displayUserName } from "@/lib/i18n/labels";
import { APP_TIME_ZONE, intlLocale } from "@/lib/i18n/format";
import { useLocale, useT } from "@/components/providers/locale-provider";
import { NotificationBell } from "@/components/layout/notification-bell";
import { ChangePasswordDialog } from "@/components/layout/change-password-dialog";
import { LanguageSwitcher } from "@/components/shared/language-switcher";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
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
            <button className="flex items-center gap-2 rounded-full pe-1 ps-1.5 hover:bg-muted">
              <div className="hidden flex-col text-end sm:flex">
                <span className="text-sm font-semibold leading-tight">{name}</span>
                <span className="text-xs text-muted-foreground leading-tight">{roleLabel(user.role, t)}</span>
              </div>
              <Avatar>
                <AvatarFallback>{name.slice(0, 1)}</AvatarFallback>
              </Avatar>
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuLabel>{name}</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem className="gap-2" onSelect={() => setPasswordOpen(true)}>
              <KeyRound className="h-4 w-4" />
              {t.users.changePassword}
            </DropdownMenuItem>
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
      </div>
    </header>
  );
}
