import {
  presentThreadShell,
  type EnvironmentProject,
  type EnvironmentThreadShell,
} from "../state/shell.ts";
import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";

import { v2ThreadShell } from "../state/orchestrationV2TestFixtures.ts";
import type { BotManifest } from "./manifest.ts";
import {
  buildBots,
  dropStaleArchiveRows,
  manifestRefreshKey,
  needsOlderSettledLookup,
  findBotChat,
  searchBots,
  sortBots,
  type ThreadLookup,
  type BotCandidate,
} from "./roster.ts";

const environmentId = EnvironmentId.make("environment-test");

function project(id: string, env = environmentId): EnvironmentProject {
  return {
    environmentId: env,
    id: ProjectId.make(id),
    title: id,
    workspaceRoot: `/bots/${id}`,
    defaultModelSelection: null,
    scripts: [],
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
  };
}

function candidate(handle: string, name = handle, title = "Assistant", env = environmentId) {
  const manifest: BotManifest = {
    version: 1,
    name,
    handle,
    title,
    description: "",
    provider: null,
    model: null,
    homeThreadTitle: `Bot Chat @${handle}`,
    createdAt: "2026-12-01T00:00:00.000Z",
  };
  return { project: project(handle, env), manifest } satisfies BotCandidate;
}

function chat(
  owner: BotCandidate,
  id: string,
  updatedAt: string,
  title?: string,
  latestUserMessageAt: string | null = null,
) {
  const shell = presentThreadShell(owner.project.environmentId, {
    ...v2ThreadShell,
    projectId: owner.project.id,
    id: ThreadId.make(id),
    title: title ?? `Bot Chat @${owner.manifest.handle}`,
    latestUserMessageAt:
      latestUserMessageAt === null ? null : DateTime.makeUnsafe(latestUserMessageAt),
  });
  return { ...shell, updatedAt };
}

function archived(
  env: EnvironmentId,
  threads: ReadonlyArray<EnvironmentThreadShell>,
  status: ThreadLookup["status"] = "loaded",
): ThreadLookup {
  return {
    environmentId: env,
    // The fixture applies `updatedAt` to the presented shell only; an archive holds the wire shape.
    threads: threads.map((thread) => ({
      ...thread.source,
      updatedAt: DateTime.makeUnsafe(thread.updatedAt),
    })),
    status,
  };
}

const noArchived = [archived(environmentId, [])];

describe("findBotChat", () => {
  it("matches only the exact title in the bot's own project and environment", () => {
    const desk = candidate("desk");
    const other = candidate("other");
    const remoteDesk = candidate("desk", "desk", "Assistant", EnvironmentId.make("remote"));
    const shells = [
      chat(desk, "near-miss", "2026-12-03T00:00:00.000Z", "Bot Chat @desk "),
      chat(desk, "lowercase", "2026-12-03T00:00:00.000Z", "bot chat @desk"),
      chat(other, "other-project", "2026-12-03T00:00:00.000Z", "Bot Chat @desk"),
      chat(remoteDesk, "other-environment", "2026-12-03T00:00:00.000Z"),
    ];
    expect(findBotChat(desk, shells)).toBeNull();

    const real = chat(desk, "real", "2026-12-02T00:00:00.000Z");
    expect(findBotChat(desk, [...shells, real])?.id).toBe(real.id);
  });

  it("skips deleted chats and picks the latest of several", () => {
    const desk = candidate("desk");
    const deleted = {
      ...chat(desk, "deleted", "2026-12-03T00:00:00.000Z"),
      deletedAt: "2026-12-03T00:00:00.000Z",
    };
    const older = chat(desk, "older", "2026-12-01T00:00:00.000Z");
    const newer = chat(desk, "newer", "2026-12-02T00:00:00.000Z");
    expect(findBotChat(desk, [deleted, older, newer])?.id).toBe(newer.id);
    expect(findBotChat(desk, [deleted])).toBeNull();
  });
});

describe("buildBots", () => {
  it("carries the chat, its ref, activity and working status, or none", () => {
    const desk = candidate("desk");
    const idle = candidate("idle");
    const deskChat = {
      ...chat(desk, "desk-chat", "2026-12-02T00:00:00.000Z"),
      remoteWorking: true,
    };
    const [withChat, withoutChat] = buildBots([desk, idle], [deskChat], noArchived);

    expect(withChat).toMatchObject({
      ref: { environmentId, projectId: desk.project.id },
      chat: deskChat,
      chatRef: { environmentId, threadId: deskChat.id },
      chatLookup: "resolved",
      working: true,
      lastActivityAt: "2026-12-02T00:00:00.000Z",
    });
    expect(withoutChat).toMatchObject({
      chat: null,
      chatRef: null,
      chatLookup: "resolved",
      working: false,
      lastActivityAt: null,
    });
  });

  it("falls back to an archived Bot Chat only when the live list has none", () => {
    const remoteId = EnvironmentId.make("remote");
    const archivedOnly = candidate("archived-only");
    const live = candidate("live");
    const remote = candidate("archived-only", "remote", "Assistant", remoteId);
    const archivedChat = chat(archivedOnly, "archived-chat", "2026-12-02T00:00:00.000Z");
    const olderArchivedChat = chat(archivedOnly, "older-archived", "2026-12-01T00:00:00.000Z");
    const liveChat = chat(live, "live-chat", "2026-12-01T00:00:00.000Z");
    const remoteChat = chat(remote, "remote-chat", "2026-12-04T00:00:00.000Z");

    const bots = buildBots(
      [archivedOnly, live, remote],
      [liveChat],
      [
        archived(environmentId, [
          olderArchivedChat,
          archivedChat,
          chat(live, "archived-live", "2026-12-03T00:00:00.000Z"),
          chat(archivedOnly, "unrelated", "2026-12-05T00:00:00.000Z", "Notes"),
        ]),
        archived(remoteId, [remoteChat]),
      ],
    );
    expect(bots.map((bot) => [bot.chatRef, bot.chatLookup])).toEqual([
      [{ environmentId, threadId: archivedChat.id }, "resolved"],
      [{ environmentId, threadId: liveChat.id }, "resolved"],
      [{ environmentId: remoteId, threadId: remoteChat.id }, "resolved"],
    ]);
    expect(bots[0]?.lastActivityAt).toBe("2026-12-02T00:00:00.000Z");
  });

  it("confirms a missing Bot Chat only from a loaded archive", () => {
    const desk = candidate("desk");
    const lookupWith = (archives: ReadonlyArray<ThreadLookup>) =>
      buildBots([desk], [], archives).map((bot) => [bot.chat?.id ?? null, bot.chatLookup]);

    expect(lookupWith([archived(environmentId, [])])).toEqual([[null, "resolved"]]);
    expect(lookupWith([archived(environmentId, [], "pending")])).toEqual([[null, "pending"]]);
    expect(lookupWith([archived(environmentId, [], "failed")])).toEqual([[null, "failed"]]);
    expect(lookupWith([])).toEqual([[null, "pending"]]);
    expect(lookupWith([archived(EnvironmentId.make("remote"), [])])).toEqual([[null, "pending"]]);
  });

  it("waits on every lookup that covers the bot's project, and only on those", () => {
    const desk = candidate("desk");
    const other = candidate("other");
    const deskChat = chat(desk, "desk-chat", "2026-12-02T00:00:00.000Z");
    const projectLookup = (
      owner: BotCandidate,
      threads: ReadonlyArray<EnvironmentThreadShell>,
      status: ThreadLookup["status"],
    ): ThreadLookup => ({
      ...archived(environmentId, threads, status),
      projectId: owner.project.id,
    });

    const bots = buildBots(
      [desk, other],
      [],
      [archived(environmentId, []), projectLookup(other, [], "pending")],
    );
    expect(bots.map((bot) => bot.chatLookup)).toEqual(["resolved", "pending"]);

    const found = buildBots(
      [desk, other],
      [],
      [
        archived(environmentId, [], "failed"),
        projectLookup(desk, [deskChat], "loaded"),
        projectLookup(other, [], "loaded"),
      ],
    );
    expect(found.map((bot) => [bot.chat?.id ?? null, bot.chatLookup])).toEqual([
      [deskChat.id, "resolved"],
      [null, "failed"],
    ]);
  });

  it("keeps a chat from the last loaded archive while a newer read loads or fails", () => {
    const desk = candidate("desk");
    const deskChat = chat(desk, "desk-chat", "2026-12-02T00:00:00.000Z");
    for (const status of ["pending", "failed"] as const) {
      const [bot] = buildBots([desk], [], [archived(environmentId, [deskChat], status)]);
      expect(bot).toMatchObject({
        chatRef: { environmentId, threadId: deskChat.id },
        chatLookup: "resolved",
      });
    }
  });

  it("needs no archive for a bot with a live Bot Chat", () => {
    const desk = candidate("desk");
    const deskChat = chat(desk, "desk-chat", "2026-12-02T00:00:00.000Z");
    const [bot] = buildBots([desk], [deskChat], [archived(environmentId, [], "failed")]);
    expect(bot).toMatchObject({ chat: deskChat, chatLookup: "resolved" });
  });

  it("is not working when its chat is idle", () => {
    const desk = candidate("desk");
    const [bot] = buildBots(
      [desk],
      [chat(desk, "desk-chat", "2026-12-02T00:00:00.000Z")],
      noArchived,
    );
    expect(bot?.working).toBe(false);
  });
});

describe("sortBots", () => {
  it("puts latest activity first and bots without a chat last", () => {
    const old = candidate("old");
    const recent = candidate("recent");
    const lonelyB = candidate("lonely-b", "Bravo");
    const lonelyA = candidate("lonely-a", "Alpha");
    const bots = buildBots(
      [lonelyB, old, lonelyA, recent],
      [
        chat(old, "old-chat", "2026-12-01T00:00:00.000Z"),
        chat(recent, "recent-chat", "2026-12-03T00:00:00.000Z"),
      ],
      noArchived,
    );

    expect(sortBots(bots).map((bot) => bot.manifest.handle)).toEqual([
      "recent",
      "old",
      "lonely-a",
      "lonely-b",
    ]);
    expect(bots.map((bot) => bot.manifest.handle)).toEqual([
      "lonely-b",
      "old",
      "lonely-a",
      "recent",
    ]);
  });

  it("ranks by chat activity, not metadata changes such as pinning or snoozing", () => {
    const pinned = candidate("pinned");
    const recent = candidate("recent");
    const bots = buildBots(
      [pinned, recent],
      [
        chat(
          pinned,
          "pinned-chat",
          "2026-12-05T00:00:00.000Z",
          undefined,
          "2026-12-01T00:00:00.000Z",
        ),
        chat(
          recent,
          "recent-chat",
          "2026-12-03T00:00:00.000Z",
          undefined,
          "2026-12-03T00:00:00.000Z",
        ),
      ],
      noArchived,
    );
    expect(sortBots(bots).map((bot) => bot.manifest.handle)).toEqual(["recent", "pinned"]);
    expect(bots[0]?.lastActivityAt).toBe("2026-12-01T00:00:00.000Z");
  });

  it("orders chats with equal or unreadable activity by name", () => {
    const zed = candidate("zed", "Zed");
    const amy = candidate("amy", "Amy");
    const bots = buildBots(
      [zed, amy],
      [chat(zed, "zed-chat", "not a date"), chat(amy, "amy-chat", "also not a date")],
      noArchived,
    );
    expect(sortBots(bots).map((bot) => bot.manifest.name)).toEqual(["Amy", "Zed"]);
  });
});

describe("searchBots", () => {
  const bots = [
    candidate("research-desk", "Ada Lovelace", "Researcher"),
    candidate("ship-it", "Shipper", "Release manager"),
  ];

  it("matches name, handle and role, ignoring case and surrounding space", () => {
    expect(searchBots(bots, "  LOVELACE ").map((bot) => bot.manifest.handle)).toEqual([
      "research-desk",
    ]);
    expect(searchBots(bots, "desk").map((bot) => bot.manifest.handle)).toEqual(["research-desk"]);
    expect(searchBots(bots, "RELEASE").map((bot) => bot.manifest.handle)).toEqual(["ship-it"]);
    expect(searchBots(bots, "ship-").map((bot) => bot.manifest.handle)).toEqual(["ship-it"]);
    expect(searchBots(bots, "nobody")).toEqual([]);
  });

  it("returns every bot for an empty query", () => {
    expect(searchBots(bots, "   ")).toBe(bots);
  });
});

describe("bot lookup rules", () => {
  it("searches older settled threads only for projects without a live or archived chat", () => {
    const desk = candidate("desk");
    const live = candidate("live");
    const archivedOnly = candidate("archived");
    const time = "2026-12-02T00:00:00.000Z";
    const bots = buildBots(
      [desk, live, archivedOnly],
      [chat(live, "live-chat", time)],
      [archived(environmentId, [chat(archivedOnly, "archived-chat", time)])],
    );
    expect(bots.filter(needsOlderSettledLookup).map((bot) => bot.ref.projectId)).toEqual([
      desk.project.id,
    ]);
  });

  it("drops stale archived rows after a live chat is renamed or moved to another project", () => {
    const desk = candidate("desk");
    const moved = candidate("moved");
    const time = "2026-12-02T00:00:00.000Z";
    const renamedChat = chat(desk, "desk-chat", time);
    const movedChat = chat(moved, "moved-chat", time);
    const retained = chat(desk, "still-archived", time);
    const rows = archived(environmentId, [renamedChat, movedChat, retained]).threads;
    const live = [
      { ...renamedChat, title: "Notes" },
      { ...movedChat, projectId: ProjectId.make("elsewhere") },
    ];
    expect(dropStaleArchiveRows(rows, new Set(live.map((thread) => thread.id)))).toEqual([rows[2]]);
  });

  it("refreshes only the written manifest, even with an unchanged project timestamp", () => {
    const projects = [project("desk"), project("other")];
    const before = projects.map((owner) => manifestRefreshKey(owner, 0));
    const after = projects.map((owner) => manifestRefreshKey(owner, owner.id === "desk" ? 1 : 0));
    expect(after[0]).not.toBe(before[0]);
    expect(after[1]).toBe(before[1]);
    const desk = project("desk");
    expect(manifestRefreshKey(project("desk", EnvironmentId.make("remote")), 0)).not.toBe(
      before[0],
    );
    expect(manifestRefreshKey({ ...desk, updatedAt: "2026-12-02T00:00:00.000Z" }, 0)).not.toBe(
      before[0],
    );
  });
});
