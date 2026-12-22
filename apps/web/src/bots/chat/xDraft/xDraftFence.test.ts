import { describe, expect, it } from "vite-plus/test";

import { splitBubbleBlocks } from "../bubbleBlocks";
import {
  isSavedExemplar,
  isFactGateEcho,
  parseXDraftCardMessage,
  parseXDraftUpdate,
  readRunMeta,
  normalizeDraftText,
  parseXDraft,
  xDraftFinalInboxPath,
  xDraftSaveExemplarMessage,
  xDraftNoteInboxPath,
  xDraftReviseMessage,
  xDraftRevisionPath,
  xDraftSaveFinalMessage,
  xDraftSavedFinalPath,
} from "./xDraftFence";

const RUN = "layton/2026-12-12_124346_complete-ai-automation";
const BODY = "you can run it for $0/month:\n\n> n8n\n> ollama\n\n1. step one:\nthe detail";

function fence(info: string, body = BODY, marker = "```") {
  return `${marker}${info}\n${body}\n${marker}`;
}

describe("parseXDraft", () => {
  it("reads the run, revision, account and exact text", () => {
    expect(parseXDraft(fence(`x-draft run=${RUN} rev=2 account=layton`))).toEqual({
      run: RUN,
      account: "layton",
      runId: "2026-12-12_124346_complete-ai-automation",
      rev: 2,
      text: BODY,
    });
  });

  it("keeps blank lines and > lines inside the draft byte for byte", () => {
    const body = "hook line\n\n\n> one\n>two\n   indented";
    expect(parseXDraft(fence(`x-draft run=${RUN} shape=tool_drop`, body))?.text).toBe(body);
  });

  it("accepts a longer fence and CRLF newlines", () => {
    const text = fence(`x-draft run=${RUN} shape=tool_drop`, "a ``` b", "````").replace(
      /\n/g,
      "\r\n",
    );
    expect(parseXDraft(text)?.text).toBe("a ``` b");
  });

  it("leaves every other code block alone", () => {
    expect(parseXDraft(fence("text"))).toBeNull();
    expect(parseXDraft(fence("ts"))).toBeNull();
    expect(parseXDraft(fence(""))).toBeNull();
    expect(parseXDraft(fence(`x-drafts run=${RUN} shape=tool_drop`))).toBeNull();
  });

  it("waits for the closing fence while the message streams", () => {
    expect(parseXDraft(`\`\`\`x-draft run=${RUN} shape=tool_drop\n${BODY}`)).toBeNull();
  });

  it("only closes on the opening fence character", () => {
    expect(parseXDraft(`\`\`\`x-draft run=${RUN} shape=tool_drop\n${BODY}\n\`\`~`)).toBeNull();
    expect(parseXDraft(`~~~x-draft run=${RUN} shape=tool_drop\n${BODY}\n\`\`\``)).toBeNull();
    expect(parseXDraft(`~~~x-draft run=${RUN} shape=tool_drop\n${BODY}\n~~~~`)?.text).toBe(BODY);
  });

  it("rejects runs that could point outside the bot's folders", () => {
    for (const run of [
      "../x",
      "layton/../../etc",
      "layton/a/b",
      "Layton/x",
      "layton/a.b",
      "layton/",
    ]) {
      expect(parseXDraft(fence(`x-draft run=${run} shape=tool_drop`)), run).toBeNull();
    }
    expect(parseXDraft(fence(`x-draft run=${RUN} rev=0 shape=tool_drop`))).toBeNull();
  });

  it("is what the bubble splitter hands over as a code block", () => {
    const message = `DRAFT for @layton_writer (tool_drop), run ${RUN}\n\n${fence(`x-draft run=${RUN} rev=1 account=layton shape=tool_drop`)}\n\nFACT GATE: PASS`;
    const code = splitBubbleBlocks(message).filter((block) => block.kind === "code");
    expect(code).toHaveLength(1);
    expect(parseXDraft(code[0]!.markdown)?.text).toBe(BODY);
  });
});

describe("x-draft paths and messages", () => {
  const draft = parseXDraft(fence(`x-draft run=${RUN} rev=1 shape=tool_drop`))!;

  it("matches what xw.py reads and writes", () => {
    expect(xDraftFinalInboxPath(draft)).toBe(
      "inbox/finals/2026-12-12_124346_complete-ai-automation.txt",
    );
    expect(xDraftSavedFinalPath(draft)).toBe(
      "runs/layton/2026-12-12_124346_complete-ai-automation/final.txt",
    );
  });

  it("sends the exact commands the bot's AGENTS.md expects", () => {
    expect(xDraftSaveFinalMessage(draft, 3)).toBe(`Save final for run ${RUN} (revision 3)`);
    expect(xDraftSaveExemplarMessage(draft)).toBe(`Save run ${RUN} as an exemplar`);
    expect(xDraftReviseMessage(draft, "cut the last line")).toBe(
      `Revise run ${RUN} from the card: cut the last line`,
    );
  });

  it("names revision and note files the way xw.py does", () => {
    const dir = "runs/layton/2026-12-12_124346_complete-ai-automation";
    expect(xDraftRevisionPath(draft, 1)).toBe(`${dir}/draft.txt`);
    expect(xDraftRevisionPath(draft, 4)).toBe(`${dir}/draft_v4.txt`);
    expect(xDraftNoteInboxPath(draft)).toBe(
      "inbox/notes/2026-12-12_124346_complete-ai-automation.txt",
    );
  });

  it("recognizes the card's own messages, old and new, and nothing else", () => {
    expect(parseXDraftCardMessage(xDraftSaveFinalMessage(draft, 2))).toEqual({
      kind: "final",
      run: RUN,
      rev: 2,
    });
    expect(parseXDraftCardMessage(`Save final for run ${RUN}`)).toEqual({
      kind: "final",
      run: RUN,
      rev: null,
    });
    expect(parseXDraftCardMessage(xDraftSaveExemplarMessage(draft))).toEqual({
      kind: "exemplar",
      run: RUN,
    });
    expect(parseXDraftCardMessage(xDraftReviseMessage(draft, "shorter\nhook"))).toEqual({
      kind: "revise",
      run: RUN,
      note: "shorter\nhook",
    });
    expect(parseXDraftCardMessage(`please save final for run ${RUN}`)).toBeNull();
    expect(parseXDraftCardMessage(`Save final for run ../etc`)).toBeNull();
  });

  it("accepts account keys through 40 characters in updates and card commands", () => {
    const run = "a".repeat(40) + "/batch-a1";
    expect(parseXDraftUpdate(`Updated ${run} to revision 2.`)).toEqual({ run, rev: 2 });
    expect(parseXDraftCardMessage(`Save run ${run} as an exemplar`)).toEqual({
      kind: "exemplar",
      run,
    });
    expect(parseXDraftUpdate(`Updated a${run} to revision 2.`)).toBeNull();
    expect(parseXDraftCardMessage(`Save run a${run} as an exemplar`)).toBeNull();
  });

  it("reads updates and hides legacy diagnostics", () => {
    expect(parseXDraftUpdate(`Updated ${RUN} to revision 4.`)).toEqual({ run: RUN, rev: 4 });
    expect(parseXDraftUpdate(`Updated ${RUN} to revision 2. Looks good!`)).toBeNull();
    expect(
      isFactGateEcho(
        "FACT GATE: FAIL (1 error(s))\n  x 15 minutes not in notes\n  ~ warning: long",
      ),
    ).toBe(true);
    expect(isFactGateEcho("FACT GATE: PASS\n\nI also changed the hook.")).toBe(false);
  });

  it("reads run.json, with nulls for anything missing", () => {
    expect(readRunMeta('{"rev": 3, "fenced": 1, "final_rev": 2, "errors": [{}]}')).toEqual({
      rev: 3,
      fenced: 1,
      finalRev: 2,
      errorCount: 1,
    });
    const empty = { rev: null, fenced: null, finalRev: null, errorCount: 0 };
    expect(readRunMeta('{"rev": 0}')).toEqual(empty);
    expect(readRunMeta("not json")).toEqual(empty);
  });
  it("reads the saved exemplar", () => {
    const exemplars = JSON.stringify({
      posts: [{ id: `own-${draft.runId}`, shape: "tool_drop", post: "the final\n" }],
    });
    expect(isSavedExemplar(exemplars, draft, "the final")).toBe(true);
    expect(isSavedExemplar(exemplars, draft, "an older final")).toBe(false);
    expect(isSavedExemplar("{}", draft, "the final")).toBe(false);
  });

  it("normalizes text the way the script stores it", () => {
    expect(normalizeDraftText("\r\n a\r\n\r\nb \n\n")).toBe("a\n\nb");
  });
});
