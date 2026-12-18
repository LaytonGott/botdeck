import {
  ProviderDriverKind,
  ProviderInstanceId,
  type ServerProvider,
  type ServerProviderModel,
} from "@t3tools/contracts";

function provider(
  instance: string,
  models: ReadonlyArray<Pick<ServerProviderModel, "slug" | "name" | "subProvider">>,
): ServerProvider {
  return {
    instanceId: ProviderInstanceId.make(instance),
    driver: ProviderDriverKind.make(instance),
    enabled: true,
    installed: true,
    version: null,
    status: "ready",
    auth: { status: "authenticated" },
    checkedAt: "2026-12-12T00:00:00.000Z",
    models: models.map((model) => ({ ...model, isCustom: false, capabilities: null })),
    skills: [],
    slashCommands: [],
  };
}

/** fx's real catalog shape: backend-qualified slugs named by the bare model ID. */
export const FX_PROVIDER = provider("fx", [
  { slug: "default", name: "Default (gpt-5.5)" },
  {
    slug: "gateway:anthropic/claude-sonnet-5.5",
    name: "anthropic/claude-sonnet-5.5",
    subProvider: "Vercel AI Gateway",
  },
  { slug: "codex:gpt-5.4-mini", name: "gpt-5.4-mini", subProvider: "Codex subscription" },
  // A configured endpoint is its own sub-provider, and its models keep their tags.
  { slug: "local:llama3:70b", name: "llama3:70b", subProvider: "local" },
  { slug: "local:local-model", name: "local-model", subProvider: "local" },
  { slug: "local:model", name: "model", subProvider: "local" },
]);

/** OpenCode slugs a model "<provider>/<model ID>" and names it by the backend. */
export const OPENCODE_PROVIDER = provider("opencode", [
  { slug: "router/Qwen3-32B", name: "Qwen3-32B", subProvider: "Router" },
  { slug: "anthropic/claude-sonnet-4", name: "Claude Sonnet 4", subProvider: "Anthropic" },
  // A real name may start with its sub-provider; it is still shown whole.
  { slug: "mistral/mistral-large-latest", name: "Mistral Large", subProvider: "Mistral" },
]);

/** Pi names a model by its full slug when the backend gives no name. */
export const PI_PROVIDER = provider("pi", [
  {
    slug: "anthropic/claude-sonnet-4",
    name: "anthropic/claude-sonnet-4",
    subProvider: "anthropic",
  },
  { slug: "openai/gpt-6-astra", name: "openai: GPT-6 Astra", subProvider: "openai" },
  // The model ID starts with its provider's name, which the picker row drops from a name.
  { slug: "demo/demo-model", name: "demo/demo-model", subProvider: "demo" },
]);
