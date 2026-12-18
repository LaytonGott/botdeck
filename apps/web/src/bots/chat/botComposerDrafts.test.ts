import type { UploadChatImageAttachment } from "@t3tools/contracts";
import { beforeEach, describe, expect, it } from "vite-plus/test";

import { useBotComposerDrafts } from "./botComposerDrafts";

function image(name: string): UploadChatImageAttachment {
  return {
    type: "image",
    name,
    mimeType: "image/png",
    sizeBytes: 4,
    dataUrl: `data:image/png;base64,${btoa(name)}`,
  };
}

const drafts = () => useBotComposerDrafts.getState().drafts;

describe("useBotComposerDrafts", () => {
  beforeEach(() => useBotComposerDrafts.setState({ drafts: {} }));

  it("keeps a separate draft per chat key", () => {
    const store = useBotComposerDrafts.getState();
    store.setText("env:a", "hello a");
    store.setText("env:b", "hello b");
    store.addImages("env:b", [image("b.png")]);

    expect(drafts()["env:a"]).toEqual({ text: "hello a", images: [] });
    expect(drafts()["env:b"]).toEqual({ text: "hello b", images: [image("b.png")] });
  });

  it("caps images at 8 across additions and removes one by index", () => {
    const store = useBotComposerDrafts.getState();
    store.addImages(
      "env:a",
      [1, 2, 3, 4, 5].map((n) => image(`${n}.png`)),
    );
    store.addImages(
      "env:a",
      [6, 7, 8, 9, 10].map((n) => image(`${n}.png`)),
    );

    expect(drafts()["env:a"]?.images.map(({ name }) => name)).toEqual(
      [1, 2, 3, 4, 5, 6, 7, 8].map((n) => `${n}.png`),
    );

    store.removeImage("env:a", 1);
    expect(drafts()["env:a"]?.images.map(({ name }) => name)).toEqual(
      [1, 3, 4, 5, 6, 7, 8].map((n) => `${n}.png`),
    );
  });

  it("skips an image that is already in the draft", () => {
    const store = useBotComposerDrafts.getState();
    store.addImages("env:a", [image("same.png")]);
    store.addImages("env:a", [image("same.png"), image("other.png")]);

    expect(drafts()["env:a"]?.images.map(({ name }) => name)).toEqual(["same.png", "other.png"]);
  });

  it("restores an unsent draft ahead of edits made since", () => {
    const store = useBotComposerDrafts.getState();
    store.setText("env:a", "typed later");
    store.addImages("env:a", [image("later.png")]);

    store.restore("env:a", { text: "first", images: [image("first.png")] });

    expect(drafts()["env:a"]).toEqual({
      text: "first\ntyped later",
      images: [image("first.png"), image("later.png")],
    });
    store.clear("env:b");
    store.restore("env:b", { text: "only", images: [] });
    expect(drafts()["env:b"]).toEqual({ text: "only", images: [] });
  });

  it("clears only the given chat key", () => {
    const store = useBotComposerDrafts.getState();
    store.setText("env:a", "keep me");
    store.setText("env:b", "drop me");

    store.clear("env:b");

    expect(drafts()).toEqual({ "env:a": { text: "keep me", images: [] } });
  });
});
