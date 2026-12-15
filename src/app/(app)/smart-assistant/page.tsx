import { notFound } from "next/navigation";
import { requireSession } from "@/lib/auth";
import { canUseAssistant } from "@/lib/permissions";
import { AssistantWidget } from "@/components/assistant/assistant-widget";

/** The assistant as a page of the system, opened from the sidebar. Same conversation as the floating button; admin only. */
export default async function SmartAssistantPage() {
  const user = await requireSession();
  if (!canUseAssistant(user) || !process.env.ASSISTANT_BRIDGE_SECRET) notFound();
  return <AssistantWidget embedded />;
}
