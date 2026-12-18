import type { EnvironmentId, ModelSelection, ScopedProjectRef } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from "react";

import {
  readLocalStorageValue,
  useLocalStorage,
  writeLocalStorageValue,
} from "~/hooks/useLocalStorage";
import { useEnvironments, usePrimaryEnvironmentId } from "~/state/environments";
import { useEnvironmentShellStatus } from "~/state/shell";

import type { Bot } from "../botRoster";
import type { BotFormValues } from "../newBot/botFormValues";
import { DEFAULT_BOTS_FOLDER, useBotsFolder } from "../newBot/botsFolder";
import {
  createBot,
  resumeCreateBot,
  type CreateBotDeps,
  type CreateBotResult,
} from "../newBot/createBot";
import { useOwnerName } from "../newBot/ownerName";
import { useCreateBotDeps } from "../newBot/useCreateBotDeps";
import { useDefaultBotModel } from "./useDefaultBotModel";

export const MAIN_BOT_CREATED_STORAGE_KEY = "t3code:bots:main-bot-created:v1";

const MainBotCreatedByEnv = Schema.Record(Schema.String, Schema.Boolean);
const EMPTY_CREATED: Readonly<Record<string, boolean>> = {};

// Written into the bot's own files, so this stays English like exampleBots.ts.
export const MAIN_BOT_PRESET = {
  name: "Main",
  // oxlint-disable-next-line t3code/no-untranslated-copy -- bot identity text written to the bot's files
  title: "Your main bot",
  description:
    // oxlint-disable-next-line t3code/no-untranslated-copy -- bot identity text written to the bot's files
    "Your everyday helper. Answers questions, does tasks on your computer, and sets up a new bot when a job needs its own.",
} as const;

export interface MainBotState {
  readonly status: "idle" | "creating" | "failed";
  readonly error: string | null;
  readonly retry: () => void;
}

type ResumableFailure = Extract<CreateBotResult, { ok: false; ref: ScopedProjectRef }>;

interface ResumableMainBot {
  readonly existing: ResumableFailure;
  readonly handle: string;
}

interface MainBotFailure {
  readonly environmentId: EnvironmentId;
  readonly message: string;
  readonly resume: ResumableMainBot | null;
  readonly deps: CreateBotDeps;
}

type MainBotOutcome =
  | { readonly kind: "skipped" }
  | { readonly kind: "created"; readonly ref: ScopedProjectRef }
  | {
      readonly kind: "failed";
      readonly message: string;
      readonly resume: ResumableMainBot | null;
      readonly deps: CreateBotDeps;
    };

const inFlightByEnvironment = new Map<EnvironmentId, Promise<MainBotOutcome>>();
const inFlightListeners = new Set<() => void>();

function notifyInFlight(): void {
  for (const listener of inFlightListeners) listener();
}

function subscribeInFlight(listener: () => void): () => void {
  inFlightListeners.add(listener);
  return () => {
    inFlightListeners.delete(listener);
  };
}

function setInFlight(environmentId: EnvironmentId, promise: Promise<MainBotOutcome>): void {
  inFlightByEnvironment.set(environmentId, promise);
  notifyInFlight();
}

function clearInFlight(environmentId: EnvironmentId, promise: Promise<MainBotOutcome>): void {
  if (inFlightByEnvironment.get(environmentId) !== promise) return;
  inFlightByEnvironment.delete(environmentId);
  notifyInFlight();
}

export function isMainBotCreated(environmentId: EnvironmentId): boolean {
  return (
    readLocalStorageValue(MAIN_BOT_CREATED_STORAGE_KEY, EMPTY_CREATED, MainBotCreatedByEnv)[
      environmentId
    ] === true
  );
}

export function markMainBotCreated(environmentId: EnvironmentId): void {
  writeLocalStorageValue(
    MAIN_BOT_CREATED_STORAGE_KEY,
    (current) =>
      current[environmentId] === true ? current : { ...current, [environmentId]: true },
    EMPTY_CREATED,
    MainBotCreatedByEnv,
  );
}

async function withMainBotLock<A>(environmentId: EnvironmentId, run: () => Promise<A>): Promise<A> {
  const locks = typeof navigator !== "undefined" ? navigator.locks : undefined;
  if (!locks) return run();
  return locks.request(`botdeck:main-bot:${environmentId}`, () => run());
}

/** Creates Main in `<botsFolder>/main`, re-adding it if a manifest is already there, else `main-2`. */
async function createMainBot(
  deps: CreateBotDeps,
  input: {
    readonly environmentId: EnvironmentId;
    readonly modelSelection: ModelSelection;
    readonly botsFolder: string;
    readonly resume?: ResumableMainBot | null;
  },
): Promise<{ readonly result: CreateBotResult; readonly handle: string }> {
  const values: BotFormValues = {
    name: MAIN_BOT_PRESET.name,
    title: MAIN_BOT_PRESET.title,
    description: MAIN_BOT_PRESET.description,
    rules: "",
    modelSelection: input.modelSelection,
    environmentId: input.environmentId,
  };
  if (input.resume) {
    const result = await resumeCreateBot(deps, values, input.botsFolder, input.resume.existing, {
      handle: input.resume.handle,
    });
    return { result, handle: input.resume.handle };
  }
  const primary = await createBot(deps, values, input.botsFolder, {
    handle: "main",
    allowExistingManifest: true,
  });
  if (primary.ok || primary.reason !== "folder-exists") {
    return { result: primary, handle: "main" };
  }
  const fallback = await createBot(deps, values, input.botsFolder, {
    handle: "main-2",
  });
  return { result: fallback, handle: "main-2" };
}

export interface UseMainBotInput {
  readonly environmentId: EnvironmentId | null;
  readonly ready: boolean;
  readonly bots: ReadonlyArray<Bot>;
  readonly isPending: boolean;
  readonly hasFailedReads: boolean;
  readonly modelSelection: ModelSelection | null;
  readonly botsFolder?: string;
  readonly makeDeps: () => CreateBotDeps;
  readonly onCreated: (ref: ScopedProjectRef) => void;
}

/** Creates the first-run Main bot once per environment when reads finish with no bots. */
export function useMainBot(input: UseMainBotInput): MainBotState {
  const {
    environmentId,
    ready,
    bots,
    isPending,
    hasFailedReads,
    modelSelection,
    botsFolder = DEFAULT_BOTS_FOLDER,
    makeDeps,
    onCreated,
  } = input;
  const [createdByEnv] = useLocalStorage(
    MAIN_BOT_CREATED_STORAGE_KEY,
    EMPTY_CREATED,
    MainBotCreatedByEnv,
  );
  const inFlight = useSyncExternalStore(
    subscribeInFlight,
    () => environmentId !== null && inFlightByEnvironment.has(environmentId),
    () => false,
  );
  const [failure, setFailure] = useState<MainBotFailure | null>(null);
  const mountedRef = useRef(true);
  const latestBotsRef = useRef(bots);
  const attachedPromiseRef = useRef<Promise<MainBotOutcome> | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tracks mount state and live roster for async race re-checks
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps latest roster readable inside an in-flight async lock callback
  useEffect(() => {
    latestBotsRef.current = bots;
  }, [bots]);

  const alreadyCreated = environmentId !== null && createdByEnv[environmentId] === true;
  const activeFailure =
    environmentId !== null &&
    failure?.environmentId === environmentId &&
    (bots.length === 0 || failure.resume !== null)
      ? failure
      : null;
  const isCreating = bots.length === 0 && inFlight;

  const startAttempt = (targetEnv: EnvironmentId, previous: MainBotFailure | null) => {
    if (modelSelection === null) return;
    const existingPromise = inFlightByEnvironment.get(targetEnv);
    const promise =
      existingPromise ??
      withMainBotLock(targetEnv, async (): Promise<MainBotOutcome> => {
        // Re-check persisted flag and live roster right before touching the folder.
        if (
          isMainBotCreated(targetEnv) ||
          (!previous?.resume && latestBotsRef.current.length > 0)
        ) {
          return { kind: "skipped" };
        }
        const deps = previous?.deps ?? makeDeps();
        try {
          const { result, handle } = await createMainBot(deps, {
            environmentId: targetEnv,
            modelSelection,
            botsFolder,
            resume: previous?.resume ?? null,
          });
          if (result.ok) {
            markMainBotCreated(targetEnv);
            return { kind: "created", ref: result.ref };
          }
          return {
            kind: "failed",
            message: result.message,
            resume: result.ref ? { existing: result, handle } : null,
            deps,
          };
        } catch (error) {
          return {
            kind: "failed",
            message: error instanceof Error ? error.message : String(error),
            resume: previous?.resume ?? null,
            deps,
          };
        }
      }).finally(() => {
        clearInFlight(targetEnv, promise);
      });

    if (!existingPromise) {
      setInFlight(targetEnv, promise);
    }
    if (attachedPromiseRef.current === promise) return;
    attachedPromiseRef.current = promise;
    void promise.then((outcome) => {
      if (attachedPromiseRef.current === promise) {
        attachedPromiseRef.current = null;
      }
      if (!mountedRef.current) return;
      if (outcome.kind === "created") {
        setFailure((current) => (current?.environmentId === targetEnv ? null : current));
        onCreated(outcome.ref);
      } else if (outcome.kind === "failed") {
        setFailure({
          environmentId: targetEnv,
          message: outcome.message,
          resume: outcome.resume,
          deps: outcome.deps,
        });
      }
    });
  };

  const triggerCreate = useEffectEvent((targetEnv: EnvironmentId) => {
    startAttempt(targetEnv, null);
  });

  const shouldCreate =
    environmentId !== null &&
    ready &&
    !isPending &&
    !hasFailedReads &&
    bots.length === 0 &&
    modelSelection !== null &&
    !alreadyCreated &&
    activeFailure === null;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- creates the first-run Main bot project on the server once per environment
  useEffect(() => {
    if (!shouldCreate) return;
    triggerCreate(environmentId);
  }, [shouldCreate, environmentId]);

  const retry = () => {
    if (
      environmentId === null ||
      !ready ||
      isPending ||
      hasFailedReads ||
      (bots.length > 0 && !activeFailure?.resume) ||
      modelSelection === null ||
      alreadyCreated ||
      inFlightByEnvironment.has(environmentId)
    ) {
      return;
    }
    const previous = activeFailure;
    setFailure(null);
    startAttempt(environmentId, previous);
  };

  return {
    status: isCreating ? "creating" : activeFailure ? "failed" : "idle",
    error: activeFailure?.message ?? null,
    retry,
  };
}

/** Wires `useMainBot` to the connected environment, its shell readiness and its default model. */
export function useFirstRunMainBot(input: {
  readonly bots: ReadonlyArray<Bot>;
  readonly isPending: boolean;
  readonly hasFailedReads: boolean;
  readonly onCreated: (ref: ScopedProjectRef) => void;
}): MainBotState {
  const { environments } = useEnvironments();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const connected = environments.filter(
    (environment) => environment.connection.phase === "connected",
  );
  const environmentId =
    connected.length === 1
      ? (connected[0]?.environmentId ?? null)
      : connected.some((environment) => environment.environmentId === primaryEnvironmentId)
        ? primaryEnvironmentId
        : null;
  const shellStatus = useEnvironmentShellStatus(environmentId);
  const modelSelection = useDefaultBotModel(environmentId);
  const [botsFolder] = useBotsFolder();
  const makeDeps = useCreateBotDeps();

  const [owner] = useOwnerName();
  return useMainBot({
    environmentId,
    ready: shellStatus === "live" && owner !== null,
    bots: input.bots,
    isPending: input.isPending,
    hasFailedReads: input.hasFailedReads,
    modelSelection,
    botsFolder,
    makeDeps,
    onCreated: input.onCreated,
  });
}
