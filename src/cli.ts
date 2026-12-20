#!/usr/bin/env node
// CLI para humanos (más el punto de entrada interno `hook`). El agente no tiene estas operaciones como herramientas.
import * as fs from "node:fs";
import * as path from "node:path";
import { createInterface } from "node:readline/promises";
import { HOOK_TARGETS } from "./adapters.js";
import type { HookPhase, HookTarget } from "./adapters.js";
import { PHASE_LOCK } from "./config-loader.js";
import { doctor, formatCheck } from "./doctor.js";
import { Guard } from "./guard.js";
import { readStdin, runHook } from "./hook.js";
import { DEFAULT_INIT, enableBlockOutside, ensureGitignore, init } from "./installer.js";
import { asLocale, setLocale, t } from "./messages.js";
import { defaultEnv, detectTargets, installTarget, isTargetInstalled, LABEL, parseTargets, uninstallTarget } from "./targets.js";
import type { Scope, Target } from "./targets.js";
import { parseArgs } from "./args.js";
import { buildConfig, runWizard } from "./wizard.js";
import type { InstallChoices } from "./wizard.js";

function fail(msg: string, code = 1): never {
  console.error(msg);
  process.exit(code);
}

async function main(): Promise<void> {
  const { positional, flags, values } = parseArgs(process.argv.slice(2));
  const [cmd, arg, arg2] = positional;
  if (values["--lang"]) {
    const l = asLocale(values["--lang"]);
    if (l) setLocale(l);
  }

  // Hot path de los hooks: no cargar nada más de lo necesario y no escribir en stdout.
  if (cmd === "hook") {
    const target = arg as HookTarget;
    const phase = arg2 as HookPhase;
    if (!HOOK_TARGETS.includes(target) || (phase !== "before" && phase !== "after")) process.exit(0); // fail-open
    const res = runHook(target, phase, await readStdin(), { failed: flags.has("--failed") });
    if (res.stderr) process.stderr.write(res.stderr + "\n", () => process.exit(res.exitCode));
    else process.exit(res.exitCode);
    return;
  }

  const root = process.cwd();
  const e = defaultEnv();
  const scope: Scope = flags.has("--project") ? "project" : "user";

  switch (cmd) {
    case "install": {
      const specGiven = values["--target"] !== undefined;
      let tools: Target[];
      if (specGiven) {
        const p = parseTargets(values["--target"] as string, e);
        if ("error" in p) fail(p.error);
        tools = p.targets;
      } else {
        const det = detectTargets(e);
        tools = det.length ? det : ["opencode"];
      }

      let choices: InstallChoices = {
        target: scope === "project" ? "project" : "global",
        pin: !flags.has("--no-pin"),
        gitignore: scope === "project" && !flags.has("--no-gitignore"),
        tools,
      };
      if (!flags.has("--yes") && process.stdin.isTTY) {
        const rl = createInterface({ input: process.stdin, output: process.stdout });
        try {
          const answer = await runWizard(root, { question: (q) => rl.question(q) }, flags.has("--project") ? "project" : undefined, {
            askTools: !specGiven,
            detected: tools,
          });
          if (!answer) {
            console.log(t("cli.cancelled"));
            return;
          }
          choices = { ...answer, tools: answer.tools ?? tools };
        } catch {
          console.log("\n" + t("cli.cancelled"));
          return;
        } finally {
          rl.close();
        }
        if (flags.has("--no-pin")) choices.pin = false;
        if (flags.has("--no-gitignore")) choices.gitignore = false;
      }

      // --block-outside activa el bloqueo de escrituras fuera de la carpeta (no interactivo incluido).
      if (flags.has("--block-outside")) {
        const c = choices.config;
        choices.config = buildConfig({
          mode: c?.mode === "warn" ? "warn" : "block",
          maxConsecutiveRepeats: c?.maxConsecutiveRepeats ?? DEFAULT_INIT.maxConsecutiveRepeats ?? 3,
          stagnationRepeats: c?.stagnationRepeats ?? DEFAULT_INIT.stagnationRepeats ?? 3,
          hardStopAfter: c?.hardStopAfter ?? 3,
          allowOnlyGlobs: c?.scope?.allowOnlyGlobs ?? [],
          denyGlobs: c?.scope?.denyGlobs ?? [],
          blockOutside: true,
        });
      }

      const sc: Scope = choices.target === "project" ? "project" : "user";
      let anyFail = false;
      for (const tg of choices.tools ?? tools) {
        const r = installTarget(tg, sc, e, { pin: choices.pin, force: flags.has("--force") });
        (r.ok ? console.log : console.error)(r.message);
        if (!r.ok) anyFail = true;
      }
      if (choices.config) {
        const cfgRes =
          flags.has("--block-outside") || choices.config.scope?.blockOutside === true
            ? enableBlockOutside(root, choices.config)
            : init(root, choices.config);
        (cfgRes.ok ? console.log : console.error)(cfgRes.message);
        if (!cfgRes.ok) anyFail = true;
      }
      if (choices.gitignore) console.log(ensureGitignore(root).message);
      if (anyFail) process.exit(1);
      break;
    }
    case "uninstall": {
      let tools: Target[] = ["opencode"];
      if (values["--target"] !== undefined) {
        const p = parseTargets(values["--target"] as string, e);
        if ("error" in p) fail(p.error);
        tools = p.targets;
      }
      let anyFail = false;
      for (const tg of tools) {
        const r = uninstallTarget(tg, scope, e);
        (r.ok ? console.log : console.error)(r.message);
        if (!r.ok) anyFail = true;
      }
      // Quitar un scope no toca el otro: avisar si el mismo destino sigue activo.
      const other: Scope = scope === "user" ? "project" : "user";
      const remains = tools.filter((tg) => isTargetInstalled(tg, other, e));
      if (remains.length) {
        console.log(
          t(scope === "user" ? "cli.projectRemains" : "cli.userRemains", {
            targets: remains.map((tg) => LABEL[tg]).join(", "),
          }),
        );
      }
      process.exit(anyFail ? 1 : 0);
      break;
    }
    case "doctor": {
      const checks = doctor(root, e);
      for (const c of checks) (c.level === "fail" ? console.error : console.log)(formatCheck(c));
      const problems = checks.filter((c) => c.level !== "ok").length;
      console.log(problems ? t("doc.summary", { n: problems }) : t("doc.allGood"));
      process.exit(checks.some((c) => c.level === "fail") ? 1 : 0);
      break;
    }
    case "init": {
      const r = init(root);
      (r.ok ? console.log : console.error)(r.message);
      process.exit(r.ok ? 0 : 1);
      break;
    }
    case "status":
      console.log(new Guard(root).status());
      break;
    case "set-phase": {
      if (!arg) fail(t("cli.setPhaseUsage"), 2);
      const guard = new Guard(root);
      const lock = path.join(root, PHASE_LOCK);
      fs.mkdirSync(path.dirname(lock), { recursive: true });
      fs.writeFileSync(lock, arg + "\n");
      guard.reset();
      guard.reload();
      console.log(guard.status());
      break;
    }
    case "reset":
      new Guard(root).reset(arg);
      console.log(arg ? t("cli.resetOne", { id: arg }) : t("cli.resetAll"));
      break;
    default:
      console.error(t("cli.usage"));
      process.exit(cmd ? 2 : 0);
  }
}

main().catch((err) => {
  console.error((err as Error).message);
  process.exit(1);
});
