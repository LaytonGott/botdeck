#!/usr/bin/env node
// Creates a bot from bot-template/, registered as a T3 project with a "Bot Chat @<handle>" thread.
// Flags: --name, --title (required); --description, --rules, --provider + --model, --bots-dir,
// --base-dir, --no-register, --dry-run. See bots/README.md.

import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";

const here = NodePath.dirname(NodeURL.fileURLToPath(import.meta.url));
const templateDir = NodePath.resolve(here, "..", "bot-template");

function parseArgs(argv) {
  const out = { register: true, dryRun: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--no-register") out.register = false;
    else if (arg === "--dry-run") out.dryRun = true;
    else if (arg.startsWith("--")) {
      const key = arg.slice(2).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      const value = argv[i + 1];
      if (value === undefined || value.startsWith("--")) fail(`Missing value for ${arg}`);
      out[key] = value;
      i++;
    } else fail(`Unexpected argument: ${arg}`);
  }
  return out;
}

function fail(message) {
  console.error(`create-bot: ${message}`);
  process.exit(1);
}

function toHandle(name) {
  const handle = name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  if (!handle) fail(`Can't make a handle from name "${name}". Use letters or digits.`);
  return handle;
}

function listFiles(dir) {
  return NodeFS.readdirSync(dir).flatMap((entry) => {
    const full = NodePath.join(dir, entry);
    return NodeFS.statSync(full).isDirectory() ? listFiles(full) : [full];
  });
}

function fill(text, vars) {
  return text.replace(/\{\{([A-Z]+)\}\}/g, (match, key) => (key in vars ? vars[key] : match));
}

// On Windows `t3` is a .cmd shim, which needs a shell. Node doesn't quote
// arguments for a shell, so quote them here.
function winQuote(arg) {
  return /[\s"^&|<>()]/.test(arg) ? `"${arg.replace(/"/g, '\\"')}"` : arg;
}

function t3(args, { dryRun }) {
  const printable = ["t3", ...args.map((a) => (/\s/.test(a) ? JSON.stringify(a) : a))].join(" ");
  console.log(`$ ${printable}`);
  if (dryRun) return "";
  // oxlint-disable-next-line t3code/no-global-process-runtime -- Standalone Node script with no Effect runtime.
  if (process.platform === "win32") {
    return NodeChildProcess.execSync(["t3", ...args.map(winQuote)].join(" "), {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "inherit"],
    });
  }
  return NodeChildProcess.execFileSync("t3", args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  });
}

function git(args, cwd) {
  try {
    NodeChildProcess.execFileSync("git", args, { cwd, stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

const opts = parseArgs(process.argv.slice(2));
if (!opts.name) fail("--name is required");
if (!opts.title) fail("--title is required");
if (Boolean(opts.provider) !== Boolean(opts.model)) fail("Pass --provider and --model together.");
if (/["%]/.test(opts.name)) fail("Names can't contain \" or %.");

const handle = toHandle(opts.name);
const botsDir = NodePath.resolve(opts.botsDir ?? NodePath.join(NodeOS.homedir(), "Bots"));
const botDir = NodePath.join(botsDir, handle);
if (NodeFS.existsSync(botDir))
  fail(`${botDir} already exists. Pick another name or delete that folder.`);

const rules = (opts.rules ?? "")
  .split(/\\n|\n/)
  .map((line) => line.trim())
  .filter(Boolean);
const vars = {
  NAME: opts.name,
  HANDLE: handle,
  TITLE: opts.title,
  DESCRIPTION: opts.description ?? "",
  RULES: rules.length
    ? rules.map((r) => `- ${r}`).join("\n")
    : "- None yet. Layton will add rules as you work together.",
};

console.log(`Creating @${handle} in ${botDir}`);

if (!opts.dryRun) {
  NodeFS.mkdirSync(botDir, { recursive: true });

  for (const file of listFiles(templateDir)) {
    const target = NodePath.join(botDir, NodePath.relative(templateDir, file));
    NodeFS.mkdirSync(NodePath.dirname(target), { recursive: true });
    NodeFS.writeFileSync(target, fill(NodeFS.readFileSync(file, "utf8"), vars));
  }

  // One source of instructions for every provider: Codex and others read AGENTS.md,
  // Claude Code reads CLAUDE.md (which imports it), Antigravity reads GEMINI.md.
  NodeFS.writeFileSync(NodePath.join(botDir, "CLAUDE.md"), "@AGENTS.md\n");
  NodeFS.writeFileSync(
    NodePath.join(botDir, "GEMINI.md"),
    NodeFS.readFileSync(NodePath.join(botDir, "AGENTS.md"), "utf8"),
  );
  NodeFS.cpSync(
    NodePath.join(botDir, ".agents", "skills"),
    NodePath.join(botDir, ".claude", "skills"),
    { recursive: true },
  );

  NodeFS.mkdirSync(NodePath.join(botDir, ".bot"), { recursive: true });
  NodeFS.writeFileSync(
    NodePath.join(botDir, ".bot", "bot.json"),
    JSON.stringify(
      {
        version: 1,
        name: opts.name,
        handle,
        title: opts.title,
        description: opts.description ?? "",
        provider: opts.provider ?? null,
        model: opts.model ?? null,
        homeThreadTitle: `Bot Chat @${handle}`,
        createdAt: new Date().toISOString(),
      },
      null,
      2,
    ) + "\n",
  );

  // Git gives every bot a history of its memory and files. Not required by T3.
  if (git(["init", "-q"], botDir)) {
    git(["add", "-A"], botDir);
    git(
      [
        "-c",
        "user.name=bot-kit",
        "-c",
        "user.email=bot-kit@localhost",
        "commit",
        "-qm",
        `Create @${handle}`,
      ],
      botDir,
    );
  }
}

if (!opts.register) {
  console.log(`Done. Add it to T3 later with: t3 project add "${botDir}" --title "${opts.name}"`);
  process.exit(0);
}

const baseDirArgs = opts.baseDir ? ["--base-dir", NodePath.resolve(opts.baseDir)] : [];
t3(["project", "add", botDir, "--title", opts.name, ...baseDirArgs], opts);

const threadArgs = [
  "thread",
  "start",
  botDir,
  "You were just created. Read AGENTS.md and MEMORY.md, then introduce yourself to Layton in two sentences: who you are and what you can do for him.",
  "--title",
  `Bot Chat @${handle}`,
];
if (opts.provider) threadArgs.push("--provider", opts.provider, "--model", opts.model);
threadArgs.push(...baseDirArgs);
t3(threadArgs, opts);

console.log(`Done. Open T3 Code and find "Bot Chat @${handle}" in the ${opts.name} project.`);
