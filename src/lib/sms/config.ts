// SMS / Employee alerts: the provider is NOT wired. Sending stays off until a provider is built AND configured, so a
// message can never spend money by accident. Both settings come from the environment, nothing is hardcoded.

export interface SmsProviderState {
  /** true only when a provider is named and sending is switched on */
  configured: boolean;
  provider: string;
  reason: "ok" | "no_provider" | "disabled";
}

/** Providers this build knows how to talk to. Empty on purpose: no provider has been wired yet. */
export const WIRED_PROVIDERS: readonly string[] = [];

export function smsProviderState(env: Record<string, string | undefined> = process.env): SmsProviderState {
  const provider = (env.SMS_PROVIDER ?? "").trim().toLowerCase();
  if (!provider || !WIRED_PROVIDERS.includes(provider)) return { configured: false, provider, reason: "no_provider" };
  if ((env.SMS_ENABLED ?? "").trim().toLowerCase() !== "true") return { configured: false, provider, reason: "disabled" };
  return { configured: true, provider, reason: "ok" };
}
