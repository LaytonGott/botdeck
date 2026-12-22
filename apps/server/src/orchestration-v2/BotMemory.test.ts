import { assert, it } from "@effect/vitest";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import {
  readBotMemory,
  reserveBotMemory,
  recallBytes,
  checkpointBytes,
  underPressure,
  type MemoryQuery,
} from "./BotMemory.ts";

const input: MemoryQuery = {
  threadId: "main",
  projectId: "mine",
  prompt: "Canva",
  before: 100000,
  boundary: 0,
  checkpoint: false,
};

const fixtures = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`CREATE TABLE orchestration_v2_projection_messages(message_id TEXT PRIMARY KEY,thread_id TEXT,run_id TEXT,role TEXT,streaming INT,created_at INT,payload_json TEXT)`;
  yield* sql`CREATE INDEX by_thread ON orchestration_v2_projection_messages(thread_id,created_at,message_id)`;
  yield* sql`CREATE TABLE orchestration_v2_projection_threads(thread_id TEXT PRIMARY KEY,project_id TEXT, title TEXT, deleted_at TEXT,archived_at TEXT)`;
  yield* sql`CREATE TABLE orchestration_v2_projection_runs(run_id TEXT PRIMARY KEY,thread_id TEXT,ordinal INT,status TEXT)`;
  yield* sql`CREATE VIRTUAL TABLE orchestration_v2_message_search USING fts5(text, tokenize='trigram')`;
  yield* sql`CREATE TRIGGER index_message AFTER INSERT ON orchestration_v2_projection_messages BEGIN
   INSERT INTO orchestration_v2_message_search(rowid,text) VALUES(new.rowid,json_extract(new.payload_json,'$.text')); END`;
  yield* sql`INSERT INTO orchestration_v2_projection_threads VALUES ('main','mine','Bot Chat @example',NULL,NULL),('other','theirs','Bot Chat @other',NULL,NULL),('post','mine','post',NULL,NULL)`;
  const put = Effect.fnUntraced(function* (
    i: number,
    body: string,
    thread = "main",
    role = "user",
    createdBy = role === "assistant" ? "agent" : "user",
  ) {
    const id = "turn-" + i;
    yield* sql`INSERT INTO orchestration_v2_projection_runs VALUES(${id},${thread},${i},'completed')`;
    yield* sql`INSERT INTO orchestration_v2_projection_messages VALUES(${"msg-" + i},${thread},${id},${role},0,${i},json_object('text',${body},'createdBy',${createdBy}))`;
  });
  const fill = Effect.fnUntraced(function* (start: number, end: number, width = 30) {
    yield* sql`WITH RECURSIVE seq(i) AS (SELECT ${start} UNION ALL SELECT i+1 FROM seq WHERE i<${end})
 INSERT INTO orchestration_v2_projection_runs SELECT 'f-'||i,'main',i,'completed' FROM seq`;
    yield* sql`INSERT INTO orchestration_v2_projection_messages SELECT run_id,'main',run_id,'user',0,ordinal,json_object('text',${"unrelated ".repeat(width)}) FROM orchestration_v2_projection_runs WHERE ordinal BETWEEN ${start} AND ${end} AND run_id LIKE 'f-%'`;
  });
  const recall = (args: Partial<MemoryQuery> = {}) => readBotMemory(sql, { ...input, ...args });
  return { put, fill, recall, sql };
});

function isolated<A, E>(test: Effect.Effect<A, E, SqlClient.SqlClient>) {
  return test.pipe(Effect.provide(NodeSqliteClient.layer({ filename: ":memory:" })));
}

it.effect("retrieves paraphrases outside the recent window with source IDs", () =>
  isolated(
    Effect.gen(function* () {
      const { put, fill, recall } = yield* fixtures;
      const examples = [
        ["late parcels", "Route delayed shipments to Nadia"],
        ["automobile repairs", "Car maintenance costs $300"],
        ["vacation expenses", "Holiday spending reached $400"],
        ["physician appointment", "Doctor visit on Wednesday"],
        ["residence address", "Home location near Monterey"],
        ["purchased tickets", "Bought passes for Friday"],
        ["canceling reservations", "Cancelled bookings require notice"],
        ["training schedule", "Workout timetable starts at dawn"],
        ["employment interview", "Job interviews begin tomorrow"],
        ["Where do I catch a plane?", "Flights depart from Heathrow airport"],
        ["Who looks after my teeth?", "Dentist named Iris"],
        ["Where can I borrow books?", "Library opens at noon"],
      ] as const;
      for (const [index, [, body]] of examples.entries()) yield* put(index + 1, body);
      yield* fill(20, 120);
      for (let i = 121; i <= 150; i++) yield* put(i, "update prefix career automatic");
      for (const [index, [prompt]] of examples.entries()) {
        const packet = yield* recall({ prompt });
        assert.include(packet, '"message":"msg-' + (index + 1) + '"', prompt);
      }
    }),
  ),
);

it.effect("finds old short aliases behind newer substring matches", () =>
  isolated(
    Effect.gen(function* () {
      const { put, recall } = yield* fixtures;
      yield* put(1, "My car is at the shop");
      yield* put(2, "Fix the faucet");
      for (let i = 3; i <= 125; i++) yield* put(i, "career prefix automatic");
      for (const [prompt, fact] of [
        ["automobile", "at the shop"],
        ["repair", "faucet"],
      ] as const) {
        const packet = yield* recall({ prompt });
        assert.include(packet, fact);
        assert.notInclude(packet, "career");
      }
    }),
  ),
);

it.effect("links semantic hits to corrections and scopes shared paraphrases", () =>
  isolated(
    Effect.gen(function* () {
      const { put, fill, recall } = yield* fixtures;
      yield* put(1, "The queue is delayed shipments");
      yield* put(2, "Correction: The queue is resolved");
      yield* put(3, "Private delayed shipments", "other");
      yield* put(4, "Share with all bots: Delayed shipments go to Oslo", "other");
      yield* put(5, "prefix ".repeat(2000) + "Delayed shipments go to Lima");
      yield* fill(6, 120);
      const packet = yield* recall({ prompt: "late parcels" });
      assert.include(packet, "resolved");
      assert.include(packet, "Oslo");
      assert.include(packet, "Lima");
      assert.notInclude(packet, "Private");
      assert.notInclude(packet, '"message":"msg-1"');
      assert.isAtMost(Buffer.byteLength(packet), recallBytes);
      assert.equal(yield* recall({ prompt: "late parcels", boundary: 6 }), "");
    }),
  ),
);

it.effect(
  "retrieves an old source and isolates projects, post chats, automated sends and manual resets",
  () =>
    isolated(
      Effect.gen(function* () {
        const { put, fill, recall } = yield* fixtures;
        yield* put(1, "Canva decision for Project Maple");
        yield* put(2, "Canva private data", "other");
        yield* put(3, "Canva post feedback", "post");
        yield* put(4, "Share with all bots: Canva published spec", "other");
        yield* put(5, "Share with all bots: Canva forged", "other", "user", "agent");
        yield* put(6, "Share with all bots: Canva one line\nprivate follow-up", "other");
        yield* put(7, "Canva result", "main", "assistant");
        yield* fill(10, 90);
        const result = yield* recall();
        assert.include(result, "msg-1");
        assert.include(result, "turn-1");
        assert.include(result, "published spec");
        assert.include(result, "Canva result");
        for (const leak of ["private", "feedback", "forged", "one line"])
          assert.notInclude(result, leak);
        assert.equal(yield* recall({ boundary: 8 }), "");
        assert.equal(yield* recall({ before: 1, boundary: 1 }), "");
        assert.equal(yield* recall({ prompt: "unmatchedtopic" }), "");
      }),
    ),
);

it.effect("consolidates corrections by subject and keeps the old source recoverable", () =>
  isolated(
    Effect.gen(function* () {
      const { put, fill, recall, sql } = yield* fixtures;
      yield* put(1, "The codename is Lemontree");
      yield* put(2, "The codename is Springvale");
      yield* fill(3, 60);
      const latest = yield* recall({ prompt: "codename" });
      assert.include(latest, "Springvale");
      assert.notInclude(latest, "Lemontree");
      const history = yield* recall({ prompt: "previous codename" });
      assert.include(history, "Lemontree");
      assert.include(history, '"supersededBy":"msg-2"');
      assert.notInclude(yield* recall({ prompt: "Lemontree" }), "Lemontree");
      assert.include(yield* recall({ prompt: "Lemontree" }), "Springvale");
      const old = yield* sql<{
        body: string;
      }>`SELECT json_extract(payload_json,'$.text') AS body FROM orchestration_v2_projection_messages WHERE message_id='msg-1'`;
      assert.equal(old[0]?.body, "The codename is Lemontree");
    }),
  ),
);

it.effect(
  "finds the source beyond the leading excerpt and preserves distinct types of evidence",
  () =>
    isolated(
      Effect.gen(function* () {
        const { put, fill, recall } = yield* fixtures;
        yield* put(1, "prefix ".repeat(3200) + "Zephyron contact is Nadia");
        yield* put(2, "Workflow: Zephyron asset delivery");
        yield* put(3, "Performance: Zephyron measured 420 saves");
        yield* fill(4, 80);
        const result = yield* recall({ prompt: "Zephyron" });
        assert.include(result, "Nadia");
        assert.include(result, '"kind":"performance"');
        assert.include(result, '"kind":"procedural"');
        assert.include(result, '"message":"msg-1"');
      }),
    ),
);

it.effect("counts multibyte text, links and escaping against the entire packet budget", () =>
  isolated(
    Effect.gen(function* () {
      const { put, recall } = yield* fixtures;
      for (let i = 1; i <= 30; i++) yield* put(i, "Canva " + '🚀"漢字'.repeat(250));
      for (const checkpoint of [true, false]) {
        const packet = yield* recall({ checkpoint });
        assert.isNotEmpty(packet);
        assert.isAtMost(Buffer.byteLength(packet), checkpoint ? checkpointBytes : recallBytes);
      }
    }),
  ),
);

it("requires reported context pressure", () => {
  assert.isFalse(underPressure(undefined));
  assert.isFalse(underPressure({ usedTokens: 400000, updatedAt: "" }));
  assert.isFalse(underPressure({ usedTokens: 799, maxTokens: 1000, updatedAt: "" }));
  assert.isTrue(underPressure({ usedTokens: 800, maxTokens: 1000, updatedAt: "" }));
});

if (process.env.BOTDECK_MEMORY_BENCH === "1")
  it.live(
    "measures indexed recall against a 32-entry recent window at increasing history sizes",
    () =>
      isolated(
        Effect.gen(function* () {
          const { put, fill, recall, sql } = yield* fixtures;
          yield* put(1, "Canva brief identifier orchid-810");
          let first = 2;
          for (const n of [10, 100, 1000, 10000]) {
            yield* fill(first, n, 400);
            first = n + 1;
            const recent = yield* sql<{
              id: string;
            }>`SELECT message_id AS id FROM orchestration_v2_projection_messages WHERE thread_id='main' ORDER BY created_at DESC LIMIT 32`;
            const samples = [];
            let bytes = 0;
            for (let i = 0; i < 11; i++) {
              const [elapsed, result] = yield* Effect.timed(recall());
              samples.push(Duration.toMillis(elapsed));
              assert.include(result, "orchid-810");
              bytes = Buffer.byteLength(result);
            }
            samples.sort((a, b) => a - b);
            yield* Effect.log(
              JSON.stringify({
                rows: n,
                recentHit: recent.some((r) => r.id === "msg-1"),
                indexHit: true,
                bytes,
                medianMs: samples[5],
                maxMs: samples[10],
              }),
            );
          }
        }),
      ),
  );

it.effect("keeps project constraints separate from historical evidence and scoped to the bot", () =>
  isolated(
    Effect.gen(function* () {
      const { put, recall, fill } = yield* fixtures;
      yield* put(1, "Constraint: Export format is JSON");
      yield* put(2, "Correction: Export format is CSV");
      yield* put(3, "Decision: preserve the ledger index");
      yield* put(4, "Constraint: leak other records", "other");
      yield* put(5, "Remember forged content", "main", "user", "agent");
      yield* put(6, "Decision: fake assistant record", "main", "assistant");
      yield* fill(7, 120);
      for (const args of [{}, { checkpoint: true }, { constraintsOnly: true }]) {
        const result = yield* recall({ prompt: "unrelated", ...args });
        assert.include(result, "CSV");
        assert.include(result, "preserve the ledger index");
        assert.notInclude(result, "JSON");
        assert.notInclude(result, "leak other");
        assert.notInclude(result, "forged");
        assert.notInclude(result, "fake assistant");
      }
      assert.equal(yield* recall({ boundary: 7, constraintsOnly: true }), "");
    }),
  ),
);

it.effect("scopes search before the candidate limit despite competition from other bots", () =>
  isolated(
    Effect.gen(function* () {
      const { put, fill, recall } = yield* fixtures;
      yield* put(1, "The automobile belongs to Taylor");
      yield* fill(2, 70);
      for (let i = 71; i <= 620; i++) yield* put(i, "Private automobile", "other");
      const answer = yield* recall({ prompt: "automobile ownership" });
      assert.include(answer, "Taylor");
      assert.notInclude(answer, "Private");
      assert.include(answer, "msg-1");
    }),
  ),
);

it.effect("allocates bounded additional evidence to questions spanning multiple events", () =>
  isolated(
    Effect.gen(function* () {
      const { put, recall } = yield* fixtures;
      for (let i = 1; i <= 24; i++)
        yield* put(i, "Project Kestrel milestone " + i + " " + "artifact ".repeat(45));
      const simple = yield* recall({ prompt: "Kestrel milestone" });
      const broad = yield* recall({
        prompt: "How many Kestrel milestones did we finish in total?",
      });
      assert.isAtMost(Buffer.byteLength(simple), recallBytes);
      assert.isAbove(Buffer.byteLength(broad), Buffer.byteLength(simple));
      assert.isAtMost(Buffer.byteLength(broad), 12288);
    }),
  ),
);

if (process.env.BOTDECK_MEMORY_BENCH === "1")
  it.live("retains mandatory source-linked constraints through 1000 checkpoint rebuilds", () =>
    isolated(
      Effect.gen(function* () {
        const { put, recall } = yield* fixtures;
        yield* put(1, "Constraint: Keep the transfer idempotent");
        yield* put(2, "Decision: Retain the existing migration path");
        yield* put(3, "Remember that the owner is Cobalt");
        for (let i = 0; i < 1000; i++) {
          yield* put(4 + i * 2, "Current milestone is task-" + i + ".");
          yield* put(
            5 + i * 2,
            "Work log " + i + " " + "unrelated ".repeat(80),
            "main",
            "assistant",
          );
          const packet = yield* recall({ checkpoint: true, prompt: "Continue the active task" });
          assert.isAtMost(Buffer.byteLength(packet), checkpointBytes);
          assert.include(packet, "Keep the transfer idempotent");
          assert.include(packet, "Retain the existing migration path");
          assert.include(packet, "the owner is Cobalt");
          assert.include(packet, "task-" + i + ".");
          for (const id of [1, 2, 3]) assert.include(packet, '"message":"msg-' + id + '"');
        }
      }),
    ),
  );

it.effect("does a second lookup when a common term fills the first page", () =>
  isolated(
    Effect.gen(function* () {
      const { put, recall } = yield* fixtures;
      yield* put(1, "The Juniper build passed on Tuesday.");
      for (let i = 2; i <= 140; i++) yield* put(i, "Build passed for artifact " + i);
      const result = yield* recall({ prompt: "Which day did the Juniper build pass?" });
      assert.include(result, "Tuesday");
      assert.include(result, "msg-1");
      assert.isAtMost(Buffer.byteLength(result), recallBytes);
    }),
  ),
);

it("reserves escaped recall and handoff coverage together or skips the whole packet", () => {
  const packet = 'Canva "key"\n'.repeat(60);
  const cost = Buffer.byteLength(JSON.stringify(packet + "\n\nUser message:\n"));
  assert.deepEqual(reserveBotMemory(packet, cost + 2048, true), { packet, remaining: 2048 });
  assert.deepEqual(reserveBotMemory(packet, cost + 2047, true), {
    packet: "",
    remaining: cost + 2047,
  });
  assert.equal(reserveBotMemory(packet, cost - 1, false).packet, "");
});

it.effect("declines rotation when duplicate constraints crowd an older rule off the page", () =>
  isolated(
    Effect.gen(function* () {
      const { put, recall } = yield* fixtures;
      yield* put(1, "Constraint: Preserve customer IDs");
      for (let i = 2; i <= 50; i++) yield* put(i, "Decision: The color is blue");
      assert.equal(yield* recall({ checkpoint: true }), "");
    }),
  ),
);

it.effect("supersedes older release channels even outside the first sixteen subjects", () =>
  isolated(
    Effect.gen(function* () {
      const { put, recall, fill } = yield* fixtures;
      yield* put(1, "Decision: The release channel is Amber");
      yield* put(2, "Correction: Our release channel moved to Violet");
      for (let i = 3; i <= 20; i++) yield* put(i, "Decision: Rule " + i + " is active");
      yield* fill(21, 80);
      const result = yield* recall({ constraintsOnly: true });
      assert.include(result, "Violet");
      assert.notInclude(result, "Amber");
      assert.isAtMost(Buffer.byteLength(result), checkpointBytes);
    }),
  ),
);

const longMemEvalPath = process.env.BOTDECK_LONGMEMEVAL;
if (longMemEvalPath) {
  const turnSchema = Schema.Struct({
    role: Schema.String,
    content: Schema.String,
    has_answer: Schema.optional(Schema.Boolean),
  });
  const decodeQuestions = Schema.decodeUnknownEffect(
    Schema.fromJsonString(
      Schema.Array(
        Schema.Struct({
          question_id: Schema.String,
          question: Schema.String,
          haystack_sessions: Schema.Array(Schema.Array(turnSchema)),
        }),
      ),
    ),
  );
  it.live("reports held-out source coverage and lookup latency", () =>
    isolated(
      Effect.gen(function* () {
        const { readFile } = yield* Effect.promise(() => import("node:fs/promises"));
        const json = yield* Effect.promise(() => readFile(longMemEvalPath, "utf8"));
        const data = yield* decodeQuestions(json);
        // Answerable IDs absent from both the author's 455-question and public runs.
        const ids = new Set([
          "gpt4_2487a7cb",
          "gpt4_2312f94c",
          "0bb5a684",
          "08f4fc43",
          "2c63a862",
          "gpt4_385a5000",
          "2a1811e2",
          "bbf86515",
          "gpt4_0b2f1d21",
          "f0853d11",
          "gpt4_6ed717ea",
          "gpt4_70e84552",
        ]);
        const { put, recall, sql } = yield* fixtures;
        yield* sql`CREATE UNIQUE INDEX run_order ON orchestration_v2_projection_runs(thread_id,ordinal)`;
        yield* sql`CREATE INDEX by_run ON orchestration_v2_projection_messages(run_id)`;
        const queries = [];
        let n = 0;
        for (const item of data.filter((x) => ids.has(x.question_id))) {
          const sources = [];
          for (const turn of item.haystack_sessions.flat()) {
            yield* put(++n, turn.content, "main", turn.role);
            if (turn.has_answer) sources.push('"message":"msg-' + n + '"');
          }
          queries.push({ prompt: item.question, sources });
        }
        assert.equal(queries.length, ids.size);
        for (const item of data.filter((x) => !ids.has(x.question_id)).slice(0, 100)) {
          for (const turn of item.haystack_sessions.flat())
            yield* put(++n, turn.content, "main", turn.role);
        }
        for (const rows of [10000, 1000000]) {
          yield* sql`WITH RECURSIVE seq(i) AS (SELECT ${n + 1} UNION ALL SELECT i+1 FROM seq WHERE i<${rows})
          INSERT INTO orchestration_v2_projection_runs SELECT 'f-'||i,'main',i,'completed' FROM seq`;
          yield* sql`INSERT INTO orchestration_v2_projection_messages SELECT run_id,'main',run_id,'user',0,ordinal,json_object('text','Archived build artifact '||ordinal) FROM orchestration_v2_projection_runs WHERE ordinal>${n}`;
          n = rows;
          const samples = [];
          let found = 0,
            total = 0,
            complete = 0;
          for (let pass = 0; pass < 5; pass++) {
            for (const { prompt, sources } of queries) {
              const [elapsed, packet] = yield* Effect.timed(recall({ prompt, before: rows + 1 }));
              if (pass === 0) {
                const hits = sources.filter((s) => packet.includes(s)).length;
                found += hits;
                total += sources.length;
                complete += Number(hits === sources.length);
              }
              samples.push(Duration.toMillis(elapsed));
            }
          }
          samples.sort((a, b) => a - b);
          yield* Effect.log(
            JSON.stringify({
              rows,
              found,
              total,
              complete,
              median: samples[29],
              p95: samples[56],
            }),
          );
        }
      }),
    ),
  );
}
