import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { normalizeTool, parseHookInput, responseText } from "../src/adapters.js";
import { runHook } from "../src/hook.js";
import { asLocale, t } from "../src/messages.js";
import { detectTargets, hasHooks, hookFile, installTarget, parseTargets, uninstallTarget } from "../src/targets.js";
import type { TargetEnv } from "../src/targets.js";
import { doctor } from "../src/doctor.js";
import { parseArgs } from "../src/args.js";

// Estos tests usan el idioma por defecto (en).
delete process.env.LOOPBREAKER_LOCALE;

const tmp = (): string => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lb-h-")));
const CLI = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src", "cli.js");

function envFor(home: string, cwd: string): TargetEnv {
  return { home, cwd, env: { HOME: home, PATH: "" } as NodeJS.ProcessEnv };
}
const payload = (o: Record<string, unknown>): string => JSON.stringify(o);

// ------------------------------------------------------------ adaptadores

test("adapters: Claude Code (snake_case)", () => {
  const ev = parseHookInput(
    { session_id: "s1", tool_name: "Bash", tool_input: { command: "ls" }, tool_use_id: "tu1", cwd: "/x", tool_response: { stdout: "a", stderr: "b" } },
    "after",
  )!;
  assert.equal(ev.tool, "bash");
  assert.equal(ev.sessionID, "s1");
  assert.equal(ev.callID, "tu1");
  assert.equal(responseText(ev.output), "a\nb");
});

test("adapters: Grok Build (camelCase) y workspaceRoot", () => {
  const ev = parseHookInput({ sessionId: "g1", toolName: "bash", toolInput: { command: "ls" }, cwd: "/c", workspaceRoot: "/w" }, "before")!;
  assert.equal(ev.sessionID, "g1");
  assert.equal(ev.root, "/w");
  assert.equal(ev.tool, "bash");
});

test("adapters: Codex apply_patch lleva el parche en command", () => {
  const n = normalizeTool("apply_patch", { command: "*** Begin Patch\n*** Update File: a.ts\n*** End Patch" });
  assert.equal(n.tool, "patch");
  assert.match(String(n.args.patchText), /Update File: a\.ts/);
});

test("adapters: heurística y mcp", () => {
  assert.equal(normalizeTool("run_shell", { command: "ls" }).tool, "bash");
  assert.equal(normalizeTool("save", { path: "a.ts", content: "x" }).tool, "edit");
  assert.equal(normalizeTool("mcp__x__y", { a: 1 }).tool, "mcp__x__y");
  assert.equal(parseHookInput({ foo: 1 }, "before"), undefined);
});

// ------------------------------------------------------------ hook

test("hook: bloquea la repetición con exit 2 y falla en abierto ante basura", () => {
  const root = tmp();
  fs.mkdirSync(path.join(root, ".git"));
  const env = { CLAUDE_PROJECT_DIR: root } as NodeJS.ProcessEnv;
  let last: ReturnType<typeof runHook> = { exitCode: 0 };
  for (let i = 0; i < 5; i++) {
    const p = { session_id: "s", tool_name: "Bash", tool_input: { command: "npm test" }, tool_use_id: `u${i}` };
    last = runHook("claude", "before", payload(p), { env });
    runHook("claude", "after", payload({ ...p, tool_response: { stdout: "same output here that is long enough to count" } }), { env });
  }
  assert.equal(last.exitCode, 2);
  assert.ok(last.stderr && last.stderr.length > 10);
  assert.equal(runHook("claude", "before", "no es json", { env }).exitCode, 0);
  assert.equal(runHook("claude", "before", "{}", { env }).exitCode, 0);
});

test("hook: la misma tool_use_id no cuenta dos veces", () => {
  const root = tmp();
  const env = { CLAUDE_PROJECT_DIR: root } as NodeJS.ProcessEnv;
  const p = payload({ session_id: "s", tool_name: "Bash", tool_input: { command: "echo 1" }, tool_use_id: "same" });
  for (let i = 0; i < 6; i++) assert.equal(runHook("claude", "before", p, { env }).exitCode, 0);
});

test("hook: procesos paralelos reales no pierden llamadas", async () => {
  const root = tmp();
  fs.mkdirSync(path.join(root, ".git"));
  const N = 8;
  const run = (i: number): Promise<number> =>
    new Promise((resolve) => {
      const c = spawn(process.execPath, [CLI, "hook", "claude", "before"], { env: { ...process.env, CLAUDE_PROJECT_DIR: root }, stdio: ["pipe", "ignore", "ignore"] });
      c.on("close", (code) => resolve(code ?? -1));
      c.stdin.end(payload({ session_id: "par", tool_name: "Bash", tool_input: { command: "echo same" }, tool_use_id: `p${i}` }));
    });
  const codes = await Promise.all(Array.from({ length: N }, (_, i) => run(i)));
  assert.ok(codes.every((c) => c === 0 || c === 2));
  assert.ok(codes.includes(2), "alguna repetición debe haberse bloqueado");
  const state = JSON.parse(fs.readFileSync(path.join(root, ".loopbreaker", "loopbreaker-state.json"), "utf8"));
  const sess = state.sessions?.par ?? state.par ?? Object.values(state.sessions ?? state)[0];
  assert.equal(sess.entries.length, N);
});

// ------------------------------------------------------------ instalador

test("install: Claude Code es idempotente, hace backup y se desinstala conservando lo ajeno", () => {
  const home = tmp();
  const e = envFor(home, tmp());
  const file = hookFile("claude", "user", e);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ theme: "dark", hooks: { PreToolUse: [{ matcher: "Edit", hooks: [{ type: "command", command: "mine" }] }] } }));

  const opts = { force: false };
  // Sin loopbreaker en PATH se niega
  assert.equal(installTarget("claude", "user", e, opts).ok, false);
  e.env.PATH = (() => {
    const bin = tmp();
    fs.writeFileSync(path.join(bin, "loopbreaker"), "#!/bin/sh\n", { mode: 0o755 });
    return bin;
  })();

  const r1 = installTarget("claude", "user", e, opts);
  assert.ok(r1.ok && r1.changed);
  assert.ok(fs.existsSync(file + ".loopbreaker.bak"));
  assert.ok(hasHooks(file));
  const r2 = installTarget("claude", "user", e, opts);
  assert.ok(r2.ok && !r2.changed);
  const data = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.equal(data.theme, "dark");
  assert.equal(data.hooks.PreToolUse.length, 2);
  assert.ok(data.hooks.PostToolUseFailure);

  const u = uninstallTarget("claude", "user", e);
  assert.ok(u.ok && u.changed);
  const after = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.equal(after.hooks.PreToolUse.length, 1);
  assert.equal(after.hooks.PreToolUse[0].hooks[0].command, "mine");
  assert.ok(!hasHooks(file));
});

test("install: Codex y Grok usan su archivo; Grok se omite si Claude ya tiene hooks", () => {
  const home = tmp();
  const bin = tmp();
  fs.writeFileSync(path.join(bin, "loopbreaker"), "#!/bin/sh\n", { mode: 0o755 });
  const e = envFor(home, tmp());
  e.env.PATH = bin;

  assert.ok(installTarget("codex", "user", e).changed);
  assert.ok(hasHooks(path.join(home, ".codex", "hooks.json")));

  assert.ok(installTarget("claude", "user", e).changed);
  const g = installTarget("grok", "user", e);
  assert.ok(g.ok && !g.changed);
  assert.ok(!fs.existsSync(hookFile("grok", "user", e)));
  const forced = installTarget("grok", "user", e, { force: true });
  assert.ok(forced.changed);
  assert.ok(uninstallTarget("grok", "user", e).changed);
  assert.ok(!fs.existsSync(hookFile("grok", "user", e)));
});

test("install: JSON ilegible o con comentarios cae al snippet manual sin tocar el archivo", () => {
  const home = tmp();
  const e = envFor(home, tmp());
  e.env.PATH = tmp();
  fs.writeFileSync(path.join(e.env.PATH, "loopbreaker"), "", { mode: 0o755 });
  const file = hookFile("claude", "user", e);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, "{ // comentario\n}");
  const r = installTarget("claude", "user", e);
  assert.equal(r.changed, false);
  assert.match(r.message, /PreToolUse/);
  assert.equal(fs.readFileSync(file, "utf8"), "{ // comentario\n}");
});

test("targets: parseTargets y detectTargets", () => {
  const home = tmp();
  fs.mkdirSync(path.join(home, ".codex"));
  const e = envFor(home, tmp());
  assert.deepEqual(detectTargets(e), ["codex"]);
  assert.deepEqual((parseTargets("auto", e) as { targets: string[] }).targets, ["codex"]);
  assert.equal((parseTargets("all", e) as { targets: string[] }).targets.length, 5);
  assert.ok("error" in parseTargets("vim", e));
});

test("doctor: avisa de duplicados Grok+Claude", () => {
  const home = tmp();
  const bin = tmp();
  fs.writeFileSync(path.join(bin, "loopbreaker"), "", { mode: 0o755 });
  const e = envFor(home, tmp());
  e.env.PATH = bin;
  installTarget("claude", "user", e);
  installTarget("grok", "user", e, { force: true });
  const checks = doctor(e.cwd, e);
  assert.ok(checks.some((c) => c.level !== "ok" && /Grok/.test(c.text)));
});

// ------------------------------------------------------------ i18n y CLI

test("i18n: inglés por defecto; español opcional", () => {
  assert.equal(asLocale("es"), "es");
  assert.equal(asLocale("fr"), undefined);
  assert.match(t("cli.cancelled"), /cancelled/);
  assert.match(t("cli.cancelled", {}, "es"), /cancelada/);
});

test("i18n: mensajes de bloqueo en inglés por defecto", () => {
  const root = tmp();
  const env = { CLAUDE_PROJECT_DIR: root } as NodeJS.ProcessEnv;
  let msg = "";
  for (let i = 0; i < 5; i++) {
    const p = { session_id: "e", tool_name: "Bash", tool_input: { command: "x" }, tool_use_id: `e${i}` };
    const r = runHook("claude", "before", payload(p), { env });
    if (r.stderr) msg = r.stderr;
  }
  assert.ok(msg, "debe bloquear");
  assert.doesNotMatch(msg, /repetid|bloque|llamada/i);
});

test("cli: parseArgs acepta --target valor y --target=valor", () => {
  const a = parseArgs(["install", "--target", "claude,codex", "--yes", "--lang=es"]);
  assert.deepEqual(a.positional, ["install"]);
  assert.equal(a.values["--target"], "claude,codex");
  assert.equal(a.values["--lang"], "es");
  assert.ok(a.flags.has("--yes"));
});

function runCli(args: string[], cwd: string, home: string): Promise<{ code: number; out: string }> {
  return new Promise((resolve) => {
    const env = { ...process.env, HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: "" };
    const c = spawn(process.execPath, [CLI, ...args], { cwd, env, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    c.stdout.on("data", (d) => (out += d));
    c.stderr.on("data", (d) => (out += d));
    c.on("close", (code) => resolve({ code: code ?? -1, out }));
  });
}

test("cli install: --block-outside crea config con bloqueo externo; --yes solo no crea config", async () => {
  const home = tmp();
  const proj = tmp();
  const r = await runCli(["install", "--yes", "--target", "opencode"], proj, home);
  assert.equal(r.code, 0, r.out);
  assert.ok(!fs.existsSync(path.join(proj, ".loopbreaker.json")));

  const proj2 = tmp();
  const r2 = await runCli(["install", "--yes", "--block-outside", "--target", "opencode"], proj2, home);
  assert.equal(r2.code, 0, r2.out);
  assert.equal(JSON.parse(fs.readFileSync(path.join(proj2, ".loopbreaker.json"), "utf8")).scope?.blockOutside, true);
});

test("cli install: --block-outside actualiza config existente conservando ajustes", async () => {
  const home = tmp();
  const proj = tmp();
  const file = path.join(proj, ".loopbreaker.json");
  const original = {
    mode: "warn",
    maxConsecutiveRepeats: 7,
    scope: { denyGlobs: ["infra/**"] },
    protectedGlobs: ["keep.txt"],
  };
  fs.writeFileSync(file, JSON.stringify(original, null, 2) + "\n");
  const r = await runCli(["install", "--yes", "--block-outside", "--target", "opencode"], proj, home);
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), {
    ...original,
    scope: { ...original.scope, blockOutside: true },
  });
  const once = fs.readFileSync(file, "utf8");
  const again = await runCli(["install", "--yes", "--block-outside", "--target", "opencode"], proj, home);
  assert.equal(again.code, 0, again.out);
  assert.match(again.out, /blockOutside was already enabled/);
  assert.equal(fs.readFileSync(file, "utf8"), once);
});

test("cli install: --block-outside rechaza JSONC o JSON inválido sin reescribir", async () => {
  const home = tmp();
  for (const [text, message] of [
    ['{\n // keep\n "mode": "warn",\n}\n', /has comments/],
    ['{ broken\n', /I cannot edit/],
  ] as const) {
    const proj = tmp();
    const file = path.join(proj, ".loopbreaker.json");
    fs.writeFileSync(file, text);
    const r = await runCli(["install", "--yes", "--block-outside", "--target", "opencode"], proj, home);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, message);
    assert.equal(fs.readFileSync(file, "utf8"), text);
  }
});

test("cli uninstall: avisa si el mismo target sigue instalado en el proyecto", async () => {
  const home = tmp();
  const proj = tmp();
  const gdir = path.join(home, ".config", "opencode");
  fs.mkdirSync(gdir, { recursive: true });
  const gfile = path.join(gdir, "opencode.json");
  const pfile = path.join(proj, "opencode.json");
  fs.writeFileSync(gfile, JSON.stringify({ plugin: ["@adayacas/loopbreaker"] }));
  fs.writeFileSync(pfile, JSON.stringify({ plugin: ["@adayacas/loopbreaker"] }));

  const r = await runCli(["uninstall"], proj, home);
  assert.equal(r.code, 0);
  assert.match(r.out, /also remains installed for this project/);
  assert.equal(JSON.parse(fs.readFileSync(gfile, "utf8")).plugin, undefined);
  assert.deepEqual(JSON.parse(fs.readFileSync(pfile, "utf8")).plugin, ["@adayacas/loopbreaker"]);
});
