import type { EnvironmentId } from "@t3tools/contracts";

// Turned off in BotDeck so the fork never prompts users to star the upstream repo.
// The guarded import keeps canvas-confetti referenced until apps/web/package.json drops it.
const STAR_PROMPT_ENABLED: boolean = false;

/** No-op in BotDeck: the upstream GitHub star prompt is disabled. */
export async function recordPromptSent(_environmentId: EnvironmentId): Promise<void> {
  if (!STAR_PROMPT_ENABLED) return;
  await import("canvas-confetti")
    .then(({ default: confetti }) => confetti({ particleCount: 0 }))
    .catch(() => undefined);
}
