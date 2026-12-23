"use client";

import { createContext, useContext } from "react";

// The pages the signed-in user may open, for the assistant's buttons: a button to a page outside them is not shown,
// so the assistant can never send someone to a refusal. Given by the app's shell; outside it (the assistant's own
// public page) there is no app to go to, so no button shows at all.
const NavAccessContext = createContext<string[] | null>(null);

export function NavAccessProvider({ paths, children }: { paths: string[]; children: React.ReactNode }) {
  return <NavAccessContext.Provider value={paths}>{children}</NavAccessContext.Provider>;
}

/** May this user open the page behind this in-app address? */
export function useCanOpen(): (href: string) => boolean {
  const paths = useContext(NavAccessContext);
  return (href: string) => {
    if (!paths) return false;
    const path = href.split("?")[0];
    if (path === "/notifications" || path === "/smart-assistant") return true;
    return paths.some((p) => path === p || path.startsWith(`${p}/`));
  };
}
