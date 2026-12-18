import { ProviderDriverKind, ProviderInstanceId, type ServerProvider } from "@t3tools/contracts";

export const KIRO_PROVIDER: ServerProvider = {
  instanceId: ProviderInstanceId.make("kiro"),
  driver: ProviderDriverKind.make("kiro"),
  enabled: true,
  installed: true,
  version: null,
  status: "ready",
  auth: { status: "authenticated" },
  checkedAt: "2026-12-05T00:00:00.000Z",
  models: [
    {
      slug: "default",
      name: "claude-sonnet-4.5",
      aliases: ["claude-sonnet-4.5"],
      isCustom: false,
      capabilities: null,
    },
  ],
  skills: [],
  slashCommands: [],
};
