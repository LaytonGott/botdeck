import { useRef, useState } from "react";

import type { BotAvatarSpec } from "../botManifest";
import type { BotFormValues } from "./botFormValues";
import { useBotsFolder } from "./botsFolder";
import { createBot, resumeCreateBot, type CreateBotResult } from "./createBot";
import { useCreateBotDeps } from "./useCreateBotDeps";

export function useCreateBot(): {
  readonly status: "idle" | "creating" | "failed";
  readonly lastResult: CreateBotResult | null;
  create(values: BotFormValues, avatar?: BotAvatarSpec | null): Promise<CreateBotResult>;
  resume(): Promise<CreateBotResult>;
} {
  const [botsFolder] = useBotsFolder();
  const makeDeps = useCreateBotDeps();
  const [creating, setCreating] = useState(false);
  const [lastResult, setLastResult] = useState<CreateBotResult | null>(null);
  const pending = useRef<Promise<CreateBotResult> | null>(null);
  const retry = useRef<(() => Promise<CreateBotResult>) | null>(null);

  function run(operation: () => Promise<CreateBotResult>) {
    setCreating(true);
    pending.current = operation()
      .then((result) => {
        setLastResult(result);
        if (result.ok) retry.current = null;
        return result;
      })
      .finally(() => {
        pending.current = null;
        setCreating(false);
      });
    return pending.current;
  }

  function create(values: BotFormValues, avatar?: BotAvatarSpec | null) {
    if (pending.current) return pending.current;
    const deps = makeDeps();
    // Retries reuse these options, so a resumed creation writes the same face.
    const options = avatar ? { avatar } : undefined;

    let previous: CreateBotResult | null = null;
    const attempt = async () => {
      previous =
        previous && !previous.ok && previous.ref
          ? await resumeCreateBot(deps, values, botsFolder, previous, options)
          : await createBot(deps, values, botsFolder, options);
      return previous;
    };
    retry.current = attempt;
    return run(attempt);
  }

  function resume() {
    if (pending.current) return pending.current;
    if (!retry.current) return Promise.reject(new Error("No failed bot creation to resume"));
    return run(retry.current);
  }

  return {
    status: creating ? "creating" : lastResult?.ok === false ? "failed" : "idle",
    lastResult,
    create,
    resume,
  };
}
