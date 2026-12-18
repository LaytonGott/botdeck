import type { ConnectionDiagnosis } from "@t3tools/client-runtime/connection";

export function brandText(text: string): string {
  return text.replace(/\bT3 Code\b/gu, "BotDeck");
}

export function brandOptional<T extends null | undefined>(text: string | T): string | T {
  return typeof text === "string" ? brandText(text) : text;
}

export function brandDiagnosis(diagnosis: ConnectionDiagnosis | null): ConnectionDiagnosis | null {
  if (diagnosis === null) return null;
  return {
    ...diagnosis,
    headline: brandText(diagnosis.headline),
    steps: diagnosis.steps.map(brandText),
    hops: diagnosis.hops.map((hop) => ({ ...hop, label: brandText(hop.label) })),
    facts: diagnosis.facts.map(([label, value]) => [brandText(label), brandText(value)]),
  };
}
