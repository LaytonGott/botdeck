import { execSync } from "node:child_process";
import { chromium } from "playwright-core";
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const app = execSync("ls -d /Applications/BotDeck*.app").toString().trim();
let failed = false;
const launch = async () => {
  // `open` gives the app the same bare environment as a double-click.
  execSync(`open -a "${app}" --args --remote-debugging-port=9333`);
  let browser;
  for (let i = 0; i < 60 && !browser; i++) {
    await sleep(2000);
    browser = await chromium.connectOverCDP("http://127.0.0.1:9333").catch(() => undefined);
  }
  if (!browser) {
    execSync("screencapture -x ../shots/no-window.png || true");
    throw new Error("app did not start");
  }
  for (let i = 0; i < 60; i++) {
    for (const page of browser.contexts().flatMap((context) => context.pages())) {
      const text = await page.locator("body").innerText().catch(() => "");
      if (text.trim().length > 40) return { browser, page };
    }
    await sleep(2000);
  }
  throw new Error("no page with text");
};
const text = async (page) => (await page.locator("body").innerText()).replace(/\n+/g, " | ").slice(0, 900);
const shot = async (page, name) => {
  await sleep(800);
  await page.screenshot({ path: `../shots/${name}.png` }).catch((e) => console.log("shot", String(e)));
  console.log(name, "::", await text(page));
};
let { browser, page } = await launch();
await page.getByRole("button", { name: "Skip for now" }).waitFor({ timeout: 60000 }).catch(() => console.log("NO WELCOME PAGE"));
await sleep(4000);
await shot(page, "1-open");
execSync("screencapture -x ../shots/1-desktop.png || true");
for (const [name, setUp, open] of [["claude", /Set up.*Claude/, /Open claude/], ["codex", /Set up.*Codex/, /Open auth/]]) {
  try {
    await page.getByRole("button", { name: setUp }).first().click();
    await sleep(1200);
    await shot(page, `2-${name}-installing`);
    const button = page.getByRole("button", { name: open }).or(page.getByRole("link", { name: open })).first();
    await button.waitFor({ timeout: 240000 });
    await shot(page, `3-${name}-signin`);
    await button.click();
    await page.getByText(/Finish signing in|Paste the code/).first().waitFor({ timeout: 20000 });
    await sleep(8000);
    await shot(page, `4-${name}-after`);
    execSync(`screencapture -x ../shots/4-${name}-desktop.png || true`);
    await page.getByRole("button", { name: /Cancel/ }).first().click();
    await sleep(3000);
    console.log("PASS", name);
  } catch (error) {
    failed = true;
    console.log("FAIL", name, String(error).slice(0, 400));
    await shot(page, `fail-${name}`);
  }
}
try {
  await page.getByRole("button", { name: "Skip for now" }).click();
  await sleep(5000);
  const skipName = page.getByRole("button", { name: "Skip", exact: true });
  if (await skipName.count()) await skipName.click();
  await sleep(1500);
  await shot(page, "5-bots");
  await page.getByRole("button", { name: "Connect", exact: true }).first().click();
  await page.getByText("Connect your AI.").waitFor({ timeout: 15000 });
  console.log("PASS connect button");
} catch (error) {
  failed = true;
  console.log("FAIL connect button", String(error).slice(0, 400));
}
process.exit(failed ? 1 : 0);
