import { BotTemplateShareError, WS_METHODS, type EnvironmentId } from "@t3tools/contracts";
import {
  createEnvironmentRpcCommand,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";

import * as Schema from "effect/Schema";

import { connectionAtomRuntime } from "~/connection/runtime";
import { useAtomCommand } from "~/state/use-atom-command";

import type { ShareTemplate } from "./templateSharing";

const isShareError = Schema.is(BotTemplateShareError);

export const botTemplateShare = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "bots:templates:share",
  tag: WS_METHODS.botsShareTemplate,
});

/** Sharing runs `gh` on the bot's own machine, where its folder lives. */
export function useShareTemplate(environmentId: EnvironmentId): ShareTemplate {
  const run = useAtomCommand(botTemplateShare, { reportFailure: false });
  return async (input) => {
    const result = await run({ environmentId, input });
    if (result._tag === "Success") return result.value;
    const failure = squashAtomCommandFailure(result);
    if (isShareError(failure)) throw failure;
    throw new BotTemplateShareError({
      reason: "failed",
      detail: failure instanceof Error ? failure.message : "",
    });
  };
}
