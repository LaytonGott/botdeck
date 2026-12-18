import { useAtomValue } from "@effect/atom-react";
import { runAtomCommand, squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import type { ProjectReadFileResult, ScopedProjectRef } from "@t3tools/contracts";
import { Effect } from "effect";
import { AsyncResult, Atom, AtomRegistry } from "effect/reactivity";
import { useEffect } from "react";
import { randomUUID } from "~/lib/utils";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { projectEnvironment } from "~/state/projects";
import type { Bot } from "../botRoster";
import { useBots } from "../useBots";
import { decodeRoomKey } from "./roomKey";
import { addRoom, removeRoom, storedRoomKey } from "./roomStore";
import {
  ROOMS_FILE_PATH,
  parseRoomsFile,
  encodeRoomsFile,
  validateRoomDraft,
  type RoomsFile,
  type StoredRoom,
} from "./roomTypes";

export interface RoomsApi {
  readonly rooms: ReadonlyArray<StoredRoom>;
  readonly isPending: boolean;
  createRoom(input: {
    name: string;
    members: ReadonlyArray<Bot>;
  }): Promise<{ ok: true; key: string } | { ok: false; message: string }>;
  deleteRoom(key: string): Promise<void>;
  updateRoom(key: string, update: (file: RoomsFile, roomId: string) => RoomsFile): Promise<void>;
  refresh(key?: string): void;
}

interface Target {
  host: ScopedProjectRef;
  cwd: string;
}

function target(bot: Bot): Target {
  return { host: bot.ref, cwd: bot.project.workspaceRoot };
}

function query({ host, cwd }: Target) {
  return projectEnvironment.readFile({
    environmentId: host.environmentId,
    input: { cwd, relativePath: ROOMS_FILE_PATH, allowMissing: true },
  });
}

function parse(file: ProjectReadFileResult) {
  if (file.truncated) return "truncated";
  if (file.exists === false) return parseRoomsFile(null);
  return file.contents === "" ? null : parseRoomsFile(file.contents);
}

const hostRead = Atom.family((key: string) => {
  const location = JSON.parse(key) as Target;
  const read = query(location);
  return Atom.make((get) => {
    const result = get(read);
    const file = AsyncResult.getOrElse(result, () => null);
    const parsed = file && parse(file);
    return {
      pending: AsyncResult.isInitial(result),
      rooms:
        (parsed === "truncated" ? null : parsed)?.rooms.map((room): StoredRoom => ({
          room,
          key: storedRoomKey(location.host, room.id),
          host: location.host,
          hostCwd: location.cwd,
        })) ?? [],
    };
  });
});

const reads = Atom.family((key: string) => {
  const targets = (JSON.parse(key) as string[]).map(hostRead);
  return Atom.make((get) => {
    const results = targets.map((atom) => get(atom));
    const rooms = results.flatMap((result) => result.rooms);
    rooms.sort(
      ({ room: a }, { room: b }) =>
        (b.messages.at(-1)?.at ?? "").localeCompare(a.messages.at(-1)?.at ?? "") ||
        b.createdAt.localeCompare(a.createdAt),
    );
    return { rooms, isPending: results.some((result) => result.pending) };
  });
});

async function readFresh(location: Target, name: string) {
  const atom = query(location);
  appAtomRegistry.refresh(atom);
  const raw = await Effect.runPromise(
    AtomRegistry.getResult(appAtomRegistry, atom, { suspendOnWaiting: true }),
  );
  const file = parse(raw);
  if (file === "truncated") {
    throw new Error(
      `The read of .bot/rooms.json of ${name} was truncated at 1 MiB. Shorten its transcripts on the host before saving.`,
    );
  }
  if (!file) throw new Error(`Could not read .bot/rooms.json of ${name}; nothing was written.`);
  return file;
}

const pending = new Map<string, Promise<RoomsFile>>();

function write(location: Target, name: string, change: (file: RoomsFile) => RoomsFile) {
  const key = JSON.stringify([location.host.environmentId, location.host.projectId]);
  const apply = async () => {
    const file = await readFresh(location, name);
    const next = change(file);
    if (file === next) return file;
    const result = await runAtomCommand(appAtomRegistry, projectEnvironment.writeFile, {
      environmentId: location.host.environmentId,
      input: { cwd: location.cwd, relativePath: ROOMS_FILE_PATH, contents: encodeRoomsFile(next) },
    });
    if (result._tag === "Failure") throw squashAtomCommandFailure(result);
    appAtomRegistry.refresh(query(location));
    return next;
  };
  const operation = (pending.get(key) ?? Promise.resolve()).then(apply, apply);
  pending.set(key, operation);
  return operation.finally(() => {
    if (pending.get(key) === operation) pending.delete(key);
  });
}

export const roomFiles = {
  read: (host: ScopedProjectRef, cwd: string) => readFresh({ host, cwd }, cwd),
  update: (host: ScopedProjectRef, cwd: string, change: (file: RoomsFile) => RoomsFile) =>
    write({ host, cwd }, cwd, change),
};

const focusTargets = new Map<string, number>();
function refreshOnFocus() {
  for (const key of focusTargets.keys()) appAtomRegistry.refresh(query(JSON.parse(key) as Target));
}

function watchFocus(keys: string) {
  const targets = JSON.parse(keys) as string[];
  if (targets.length === 0) return;
  if (!focusTargets.size) window.addEventListener("focus", refreshOnFocus);
  for (const key of targets) focusTargets.set(key, (focusTargets.get(key) ?? 0) + 1);
  return () => {
    for (const key of targets) {
      const count = focusTargets.get(key)! - 1;
      if (count) focusTargets.set(key, count);
      else focusTargets.delete(key);
    }
    if (!focusTargets.size) window.removeEventListener("focus", refreshOnFocus);
  };
}

export function useRooms(): RoomsApi {
  const { bots, isPending } = useBots();
  const keys = JSON.stringify(bots.map((bot) => JSON.stringify(target(bot))));
  const state = useAtomValue(reads(keys));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Re-read host files changed by other windows when this window regains focus.
  useEffect(() => watchFocus(keys), [keys]);

  function resolve(key: string) {
    const parts = decodeRoomKey(key);
    const bot =
      parts &&
      bots.find(
        ({ ref }) => ref.environmentId === parts.environmentId && ref.projectId === parts.projectId,
      );
    return bot && { bot, roomId: parts.roomId };
  }

  const updateRoom: RoomsApi["updateRoom"] = async (key, update) => {
    const match = resolve(key);
    if (!match) throw new Error("unknown-room-host");
    await write(target(match.bot), match.bot.manifest.name, (file) => update(file, match.roomId));
  };
  return {
    ...state,
    isPending: isPending || state.isPending,
    async createRoom({ name, members }) {
      const error = validateRoomDraft(
        name,
        members.map((bot) => bot.manifest.handle),
      );
      const host = members[0];
      if (error || !host) return { ok: false, message: error ?? "too-few-members" };
      if (members.some((bot) => bot.ref.environmentId !== host.ref.environmentId))
        return { ok: false, message: "mixed-environments" };
      const id = randomUUID();
      const key = storedRoomKey(host.ref, id);
      await write(target(host), host.manifest.name, (file) =>
        addRoom(file, {
          id,
          name,
          members: members.map(({ manifest }) => ({
            handle: manifest.handle,
            name: manifest.name,
          })),
          createdAt: new Date().toISOString(),
        }),
      );
      return { ok: true, key };
    },
    updateRoom,
    deleteRoom: (key) => updateRoom(key, removeRoom),
    refresh(key) {
      const match = key === undefined ? null : resolve(key);
      const hosts = key === undefined ? bots : match ? [match.bot] : [];
      for (const bot of hosts) appAtomRegistry.refresh(query(target(bot)));
    },
  };
}
