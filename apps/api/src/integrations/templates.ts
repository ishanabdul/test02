/**
 * Message wording (NTF-002). Defaults for the demo: the owner approves the final wording and channels
 * before any real provider is connected (OD-035, OD-046). English only for now.
 */
export const TEMPLATES = {
  fee_reminder: {
    label: "Fee reminder",
    text: "Hello {guardian}, this is {branch}. {student}'s account shows {amount} still to pay. Please pay at the front desk or reply to this message. Thank you.",
  },
  membership_ending: {
    label: "Membership ending",
    text: "Hello {guardian}, this is {branch}. {student}'s {plan} ends on {date}. Please speak to the front desk to renew. Thank you.",
  },
  class_cancelled: {
    label: "Class cancelled",
    text: "Hello {guardian}, this is {branch}. {student}'s {class} class on {date} at {time} is cancelled: {reason}. Sorry for the inconvenience.",
  },
} as const;

export type TemplateKey = keyof typeof TEMPLATES;
export const TEMPLATE_KEYS = Object.keys(TEMPLATES) as [TemplateKey, ...TemplateKey[]];

export function render(key: TemplateKey, vars: Record<string, string>): string {
  return TEMPLATES[key].text.replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? "");
}
