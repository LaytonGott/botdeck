import { expect, it, vi } from "vite-plus/test";

import { render } from "../../../test/render";
import "../../index.css";

import { MarkdownLinkContext } from "./ChatMarkdownMedia";
import { MarkdownExternalLinkContent } from "./MarkdownExternalLink";

it.each(["plain", "formatted"] as const)(
  "keeps %s long links bounded in the DOM without losing text or wrapping",
  async (kind) => {
    const link = (url: string) => (
      <div className="chat-markdown w-64">
        <table>
          <tbody>
            <tr>
              <td>
                <a href={url}>
                  <MarkdownExternalLinkContent
                    host="github.com"
                    plainText={kind === "plain" ? url : null}
                  >
                    <MarkdownLinkContext value>
                      {url}
                      {kind === "formatted" ? <strong> details</strong> : null}
                    </MarkdownLinkContext>
                  </MarkdownExternalLinkContent>
                </a>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    );
    const url = (length: number) => `https://github.com/search?q=${"a".repeat(length)}`;
    await using screen = await render(link(url(128)));
    const initialElementCount = screen.container.querySelectorAll("a *").length;

    const longUrl = url(16_000);
    await screen.rerender(link(longUrl));
    await vi.waitFor(() => {
      const anchor = screen.container.querySelector("a")!;
      const table = screen.container.querySelector("table")!;
      expect(anchor.getAttribute("href")).toBe(longUrl);
      expect(anchor.textContent).toBe(longUrl + (kind === "formatted" ? " details" : ""));
      expect(anchor.querySelectorAll("*")).toHaveLength(initialElementCount);
      if (kind === "formatted")
        expect(anchor.querySelector("strong")?.textContent).toBe(" details");
      expect(table.scrollWidth).toBeLessThanOrEqual(
        screen.container.firstElementChild!.clientWidth,
      );
    });
  },
);

it("reuses a loaded favicon on remount and falls back to a globe on failure", async () => {
  // Keep the lazy image outside the loading threshold so the network cannot race the events.
  const link = (key: string) => (
    <div key={key} className="absolute top-[100000px]">
      <MarkdownExternalLinkContent host="pending.example.org" plainText="Docs">
        Docs
      </MarkdownExternalLinkContent>
    </div>
  );
  await using screen = await render(link("first"));
  const favicon = screen.container.querySelector("img")!;
  expect(favicon.complete).toBe(false);
  expect(screen.container.querySelector("svg")).toBeVisible();
  favicon.dispatchEvent(new Event("load"));
  await vi.waitFor(() => expect(screen.container.querySelector("svg")).toBeNull());
  await screen.rerender(link("second"));
  const remounted = screen.container.querySelector("img")!;
  expect(remounted).not.toBe(favicon);
  expect(remounted.complete).toBe(false);
  expect(screen.container.querySelector("svg")).toBeNull();
  expect(remounted).not.toHaveClass("opacity-0");
  remounted.dispatchEvent(new Event("error"));
  await vi.waitFor(() => expect(screen.container.querySelector("svg")).toBeVisible());
  expect(screen.container.querySelector("img")).toBeNull();
});
