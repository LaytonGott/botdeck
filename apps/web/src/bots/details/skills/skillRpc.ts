import { WS_METHODS } from "@t3tools/contracts";
import { createEnvironmentRpcCommand } from "@t3tools/client-runtime/state/runtime";

import { connectionAtomRuntime } from "~/connection/runtime";

/** A plain `git clone` into a folder; the skills cache uses it, never a project. */
export const skillCloneRepository = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "bots:skills:clone-repository",
  tag: WS_METHODS.sourceControlCloneRepository,
});

/** One uncached read of a file in the skills cache. */
export const skillReadFile = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "bots:skills:read-file",
  tag: WS_METHODS.projectsReadFile,
});
