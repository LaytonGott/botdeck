import type { EnvironmentId, ModelSelection } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { BotIcon, PlusIcon } from "lucide-react";
import { useState } from "react";

import { Button } from "~/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "~/components/ui/empty";
import { Spinner } from "~/components/ui/spinner";
import { toastManager } from "~/components/ui/toast";
import { cn } from "~/lib/utils";
import { useEnvironments, usePrimaryEnvironmentId } from "~/state/environments";

import { BotAvatarFace } from "../avatar/BotAvatarFace";
import { EMPTY_BOT_FORM_VALUES } from "../newBot/botFormValues";
import type { CreateBotResult } from "../newBot/createBot";
import { useCreateBot } from "../newBot/useCreateBot";
import { useBotsScreenStore, type NewBotPreset } from "../screen/botsScreenStore";
import { BOTS_THEME } from "../screen/botsTheme";
import { useOpenBot } from "../screen/useSelectedBot";
import { useOwnerName } from "../newBot/ownerName";
import { ConnectProviderHint } from "./ConnectProviderHint";
import { exampleBotCards } from "./exampleBots";
import { useDefaultBotModel } from "./useDefaultBotModel";

interface ExampleTarget {
  readonly environmentId: EnvironmentId;
  readonly modelSelection: ModelSelection;
}

export function BotsEmptyState(): React.ReactElement {
  const connected = useEnvironments().environments.filter(
    (environment) => environment.connection.phase === "connected",
  );
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const environmentId =
    connected.length === 1 ? (connected[0]?.environmentId ?? null) : primaryEnvironmentId;

  return (
    <div
      className={cn(
        "flex min-h-0 flex-1 flex-col overflow-y-auto scrollbar-gutter-both",
        BOTS_THEME.emptyState,
      )}
    >
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <BotIcon />
          </EmptyMedia>
          <EmptyTitle>
            <T>No bots yet</T>
          </EmptyTitle>
          <EmptyDescription>
            <T>
              A bot is a teammate with its own role, memory and model. Create one, or start with an
              example.
            </T>
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent className="max-w-md">
          <Button onClick={() => useBotsScreenStore.getState().openNewBot()}>
            <PlusIcon />
            <T>New Bot</T>
          </Button>
          {environmentId ? (
            <ExampleBotsOn environmentId={environmentId} />
          ) : (
            <ExampleBots target={null} />
          )}
        </EmptyContent>
      </Empty>
    </div>
  );
}

function ExampleBotsOn({ environmentId }: { readonly environmentId: EnvironmentId }) {
  const modelSelection = useDefaultBotModel(environmentId);
  return (
    <>
      {modelSelection ? null : (
        <ConnectProviderHint
          environmentId={environmentId}
          className={cn(BOTS_THEME.card, "w-full px-4 py-3")}
        />
      )}
      <ExampleBots target={modelSelection ? { environmentId, modelSelection } : null} />
    </>
  );
}

async function createExample(
  create: () => Promise<CreateBotResult>,
  onError: (description: string) => void,
  onSettled: () => void,
) {
  try {
    return await create();
  } catch (error) {
    onError(error instanceof Error ? error.message : String(error));
    return null;
  } finally {
    onSettled();
  }
}

function ExampleBots({ target }: { readonly target: ExampleTarget | null }) {
  const gt = useGT();
  const [owner] = useOwnerName();
  const { status, create } = useCreateBot();
  const openBot = useOpenBot();
  const [creating, setCreating] = useState<string | null>(null);
  const busy = creating !== null || status === "creating";

  const failed = (preset: NewBotPreset, description: string) => {
    toastManager.add({
      type: "error",
      title: gt`Could not create ${{ name: preset.name }}`,
      description,
    });
  };

  const start = async (preset: NewBotPreset) => {
    // Without a ready model the dialog asks for one.
    if (!target) {
      useBotsScreenStore.getState().openNewBot(preset);
      return;
    }
    setCreating(preset.name);
    const result = await createExample(
      () => create({ ...EMPTY_BOT_FORM_VALUES, ...preset, ...target }),
      (description) => failed(preset, description),
      () => setCreating(null),
    );
    if (!result) return;
    if (result.ok) {
      openBot(result.ref);
      return;
    }
    failed(
      preset,
      result.reason === "folder-exists"
        ? gt`A folder for this bot already exists: ${{ path: result.message }}`
        : result.message,
    );
  };

  return (
    <div className="mt-2 flex w-full min-w-0 flex-col gap-2">
      <div className={cn(BOTS_THEME.sectionLabel, "text-left")}>
        <T>Examples</T>
      </div>
      <div className="grid w-full grid-cols-1 gap-2 sm:grid-cols-2">
        {exampleBotCards(owner?.trim() ?? "").map(({ preset, shape, color }) => (
          <button
            key={preset.name}
            type="button"
            aria-label={gt`Create example bot ${{ name: preset.name }}`}
            aria-busy={creating === preset.name || undefined}
            disabled={busy}
            onClick={() => void start(preset)}
            className={cn(
              BOTS_THEME.liftedCard,
              "flex min-w-0 items-start gap-3 p-3 text-left text-pretty focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-64",
            )}
          >
            <BotAvatarFace shape={shape} color={color} size={32} className="shrink-0" />
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="flex min-w-0 items-center gap-2">
                <span className="min-w-0 truncate text-sm font-medium">{preset.name}</span>
                {creating === preset.name ? (
                  <Spinner size="sm" tone="muted" className="ms-auto shrink-0" />
                ) : null}
              </span>
              <span className="line-clamp-2 text-xs text-muted-foreground">{preset.title}</span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
