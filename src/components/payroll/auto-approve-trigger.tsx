"use client";

import { useEffect, useRef } from "react";
import { runPayrollAutoApprove } from "@/lib/actions/payroll";

/**
 * Opening the payroll page is the moment the system notices that a pay month has ended: with the auto-approve
 * switch on (Settings, default off), a month still "calculated" whose last day has passed approves itself here.
 * The approval goes through the same apply function as the button, so its audit entry and its page refresh look
 * exactly like a manual one. Off, or nothing due: a no-op.
 */
export function AutoApproveTrigger() {
  const ran = useRef(false);
  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    void runPayrollAutoApprove();
  }, []);
  return null;
}
