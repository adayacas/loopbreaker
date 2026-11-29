import * as fs from "node:fs";
import * as path from "node:path";
import { execFileSync } from "node:child_process";
import { LOG_FILE, STATE_FILE, loadConfig } from "./config-loader.js";
import { blockMessage, check, family, newSession, record, recordResult, resultText, signature, WRITE_TOOLS } from "./loop-detector.js";
import { t } from "./messages.js";
import type { MessageKey } from "./messages.js";
import { bashWrites, checkPaths, gitViolations, writtenPaths } from "./scope-validator.js";
import type { ResolvedConfig, SessionState } from "./types.js";

type StateFile = { sessions: Record<string, SessionState> };

/** Sesiones que se conservan en disco: las más recientes. Evita que el estado crezca sin límite. */
const MAX_SESSIONS = 50;
/** Un bloqueo de archivo más viejo que esto se considera de un proceso muerto y se retira. */
const LOCK_STALE_MS = 5000;
/** Tiempo máximo esperando el bloqueo; pasado esto se sigue sin él (nunca se frena al agente por esto). */
const LOCK_WAIT_MS = 1500;

/** Un repo no confiable puede poner symlinks en .opencode: nunca escribimos a través de ellos. */
function isSymlink(f: string): boolean {
  try {
    return fs.lstatSync(f).isSymbolicLink();
  } catch {
    return false;
  }
}

function sleep(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/** Núcleo del guardián: independiente de la herramienta que lo llame (plugin de OpenCode o hooks por CLI). */
export class Guard {
  cfg: ResolvedConfig;
  private state: StateFile = { sessions: {} };
  /** Sesiones que ESTE proceso ha tocado: al guardar solo se sobrescriben estas, no las de otros procesos. */
  private touched = new Set<string>();
  /** Sesiones que este proceso ya guardó con éxito: si luego desaparecen del disco, se reseteó desde fuera. */
  private savedOk = new Set<string>();
  private clearAll = false;
  private lockDepth = 0;
  /** Errores internos ya registrados (evita llenar el log con el mismo fallo repetido). */
  private reported = new Set<string>();
  lastError?: string;
  errorCount = 0;

  constructor(readonly root: string) {
    this.cfg = loadConfig(root);
    this.load();
    this.harden();
  }

  private get L() {
    return this.cfg.locale;
  }

  /**
   * Un fallo interno nunca rompe la sesión del agente, pero tampoco se esconde:
   * queda en el log (una vez por tipo) y en `status`.
   */
  private fail(where: MessageKey, e: unknown): void {
    // Los errores de JSON.parse citan un trozo del contenido: no se reenvían al log.
    const detail = e instanceof SyntaxError ? t("err.json", {}, this.L) : ((e as Error)?.message ?? String(e));
    const msg = `${t(where, {}, this.L)}: ${detail}`.replace(/\s+/g, " ").slice(0, 300);
    this.lastError = msg;
    this.errorCount++;
    // Se deduplica por tipo de fallo, no por texto: el mensaje incluye rutas con nombres de temporales aleatorios.
    const kind = `${where}|${(e as NodeJS.ErrnoException)?.code ?? (e as Error)?.name ?? "error"}`;
    if (this.reported.has(kind)) return;
    this.reported.add(kind);
    this.log({ event: "internal-error", where, message: msg });
  }

  /** Endurece archivos existentes de versiones anteriores (0644 -> 0600). */
  private harden(): void {
    for (const f of [STATE_FILE, LOG_FILE]) {
      const full = path.join(this.root, f);
      if (isSymlink(full)) continue;
      try {
        fs.chmodSync(full, 0o600);
      } catch (e) {
        // ENOENT es lo normal (el archivo aún no existe); cualquier otro fallo sí se reporta.
        if ((e as NodeJS.ErrnoException).code !== "ENOENT") this.fail("err.harden", e);
      }
    }
  }

  /** La configuración se relee en cada llamada: cambiar de fase surte efecto sin reiniciar. */
  reload(): void {
    this.cfg = loadConfig(this.root);
  }

  /**
   * Exclusión mutua entre procesos con un archivo creado con O_EXCL ("wx").
   * Cada hook de una herramienta es un proceso nuevo y puede haber llamadas en paralelo:
   * sin esto, dos procesos leen el mismo estado y el último en escribir borra el cambio del otro.
   * Si no se consigue el bloqueo a tiempo, se sigue sin él: el guardián nunca frena al agente por esto.
   */
  private withLock<T>(fn: () => T): T {
    if (this.lockDepth > 0) return fn();
    const lockFile = path.join(this.root, STATE_FILE) + ".lock";
    let fd: number | undefined;
    try {
      fs.mkdirSync(path.dirname(lockFile), { recursive: true, mode: 0o700 });
      const deadline = Date.now() + LOCK_WAIT_MS;
      for (;;) {
        try {
          fd = fs.openSync(lockFile, "wx", 0o600);
          break;
        } catch (e) {
          if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
          try {
            if (Date.now() - fs.statSync(lockFile).mtimeMs > LOCK_STALE_MS) {
              fs.rmSync(lockFile, { force: true });
              continue;
            }
          } catch {
            continue; // el bloqueo desapareció entre medias: reintentar ya
          }
          if (Date.now() > deadline) throw new Error("timeout");
          sleep(3 + Math.floor(Math.random() * 12));
        }
      }
    } catch (e) {
      fd = undefined;
      this.fail("err.lock", e);
    }
    this.lockDepth++;
    try {
      return fn();
    } finally {
      this.lockDepth--;
      if (fd !== undefined) {
        try {
          fs.closeSync(fd);
        } catch {
          /* ya cerrado */
        }
        try {
          fs.rmSync(lockFile, { force: true });
        } catch {
          /* ya retirado */
        }
      }
    }
  }

  /** Lee el estado del disco. Sin archivo = undefined sin error; archivo ilegible = undefined y se reporta. */
  private readDisk(): StateFile | undefined {
    const f = path.join(this.root, STATE_FILE);
    if (isSymlink(f)) return undefined;
    try {
      const raw = JSON.parse(fs.readFileSync(f, "utf8"));
      return raw && typeof raw === "object" && raw.sessions && typeof raw.sessions === "object" ? raw : undefined;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") this.fail("err.read", e);
      // Migración legacy: intenta leer el estado de ubicaciones anteriores.
      const legacyPaths = [".opencode/loopbreaker-state.json", ".opencode/.aeg-state.json", ".aeg-state.json"];
      for (const lp of legacyPaths) {
        const lf = path.join(this.root, lp);
        if (isSymlink(lf)) continue;
        try {
          const raw = JSON.parse(fs.readFileSync(lf, "utf8"));
          if (raw && typeof raw === "object" && raw.sessions && typeof raw.sessions === "object") {
            // Mover a la nueva ubicación.
            try {
              fs.mkdirSync(path.dirname(f), { recursive: true, mode: 0o700 });
              fs.writeFileSync(f, JSON.stringify(raw), { mode: 0o600, flag: "wx" });
            } catch {
              /* si no se puede migrar, se sigue usando el legacy en memoria */
            }
            return raw as StateFile;
          }
        } catch {
          /* intentar siguiente */
        }
      }
      return undefined;
    }
  }

  private load(): void {
    const disk = this.readDisk();
    if (!disk) return; // sin estado previo o corrupto (ya reportado): empezamos limpio
    this.state = disk;
    // Migración: versiones anteriores guardaban los primeros 120 caracteres de cada salida.
    let dirty = false;
    for (const s of Object.values(this.state.sessions)) {
      if (!s || !Array.isArray(s.entries)) continue;
      for (const e of s.entries) {
        if (e && Object.prototype.hasOwnProperty.call(e, "snippet")) {
          delete e.snippet;
          dirty = true;
        }
      }
    }
    if (dirty) this.save();
  }

  /**
   * Trae la sesión del disco, que es la verdad cuando hay varios procesos.
   * El fragmento de salida solo vive en memoria (nunca se persiste), así que se conserva al recargar.
   */
  private syncSession(id: string): void {
    const disk = this.readDisk();
    if (!disk) return;
    const ds = disk.sessions[id];
    if (!ds) {
      // Desapareció del disco después de que este proceso la guardara: alguien la reseteó desde fuera.
      if (this.savedOk.has(id)) {
        delete this.state.sessions[id];
        this.savedOk.delete(id);
      }
      return;
    }
    const keep = new Map<string, string>();
    for (const e of this.state.sessions[id]?.entries ?? []) if (e.resultHash && e.snippet) keep.set(e.resultHash, e.snippet);
    for (const e of ds.entries ?? []) {
      const sn = e.resultHash ? keep.get(e.resultHash) : undefined;
      if (sn) e.snippet = sn;
    }
    this.state.sessions[id] = ds;
  }

  /**
   * Guarda el estado sin corromperlo ni pisar a otros procesos:
   * - mezcla con lo que haya en disco y solo sobrescribe las sesiones que este proceso tocó;
   * - escribe a un archivo temporal (flag "wx": nunca sigue un symlink previo) y lo renombra,
   *   así un lector o un fallo a mitad de escritura nunca ve JSON a medias.
   */
  private save(): void {
    const f = path.join(this.root, STATE_FILE);
    if (isSymlink(f)) return;
    const tmp = `${f}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
    try {
      const disk = this.clearAll ? undefined : this.readDisk();
      const sessions: Record<string, SessionState> = { ...(disk?.sessions ?? {}) };
      for (const id of this.touched) {
        const s = this.state.sessions[id];
        if (s) sessions[id] = s;
        else delete sessions[id];
      }
      // Poda: se conservan las sesiones más recientes (y siempre las que este proceso está usando).
      const ids = Object.keys(sessions);
      if (ids.length > MAX_SESSIONS) {
        const droppable = ids.filter((id) => !this.touched.has(id)).sort((a, b) => (sessions[a]?.updated ?? 0) - (sessions[b]?.updated ?? 0));
        for (const id of droppable.slice(0, ids.length - MAX_SESSIONS)) delete sessions[id];
      }
      this.state.sessions = sessions;

      fs.mkdirSync(path.dirname(f), { recursive: true, mode: 0o700 });
      // El snippet se usa solo en memoria para citar la salida en el mensaje de bloqueo.
      // Nunca se persiste: puede contener tokens, variables de entorno o credenciales.
      const data = JSON.stringify(this.state, (k, v) => (k === "snippet" ? undefined : v));
      fs.writeFileSync(tmp, data, { mode: 0o600, flag: "wx" });
      fs.renameSync(tmp, f);
      this.clearAll = false;
      for (const id of this.touched) if (this.state.sessions[id]) this.savedOk.add(id);
    } catch (e) {
      try {
        fs.rmSync(tmp, { force: true });
      } catch {
        /* nada que limpiar */
      }
      this.fail("err.save", e);
    }
  }

  private log(event: Record<string, unknown>): void {
    try {
      const f = path.join(this.root, LOG_FILE);
      if (isSymlink(f)) return;
      fs.mkdirSync(path.dirname(f), { recursive: true, mode: 0o700 });
      // El motivo de estancamiento cita la salida: se redacta antes de tocar el disco.
      const safe = Object.fromEntries(
        Object.entries(event).map(([k, v]) => [
          k,
          typeof v === "string" ? v.replace(/«[^»]*»/g, "«…»").slice(0, 500) : v,
        ]),
      );
      fs.appendFileSync(f, JSON.stringify({ t: new Date().toISOString(), ...safe }) + "\n", { mode: 0o600 });
      fs.chmodSync(f, 0o600);
    } catch (e) {
      // Si ni el log funciona no hay dónde registrarlo: queda solo en `status` (y no se reintenta, para no entrar en bucle).
      this.lastError = `${t("err.writeLog", {}, this.L)}: ${(e as Error)?.message ?? String(e)}`.replace(/\s+/g, " ").slice(0, 300);
      this.errorCount++;
    }
  }

  session(id: string): SessionState {
    this.touched.add(id);
    const s = (this.state.sessions[id] ??= newSession());
    s.updated = Date.now();
    return s;
  }

  /**
   * Antes de ejecutar una herramienta. Devuelve el mensaje de bloqueo o undefined si puede seguir.
   * En modo "warn" solo registra en el log. `callID` (si la herramienta lo da) evita contar dos veces
   * una misma llamada cuando el hook está registrado más de una vez.
   */
  before(sessionID: string, tool: string, args: Record<string, unknown> = {}, callID?: string): string | undefined {
    return this.withLock(() => this.beforeLocked(sessionID, tool, args, callID));
  }

  private beforeLocked(sessionID: string, tool: string, args: Record<string, unknown>, callID?: string): string | undefined {
    this.reload();
    this.syncSession(sessionID);
    const s = this.session(sessionID);
    if (callID && s.entries.some((e) => e.callID === callID)) return undefined; // invocación duplicada
    const sig = signature(tool, args, this.root);
    const fam = family(tool, args);

    // 1) alcance (solo escrituras)
    let reason: string | undefined;
    let kind = "scope";
    const paths = WRITE_TOOLS.has(tool)
      ? writtenPaths(tool, args)
      : tool === "bash" && typeof args.command === "string"
        ? bashWrites(args.command)
        : [];
    if (paths.length) {
      const v = checkPaths(this.cfg, paths);
      if (v.blocked) reason = v.reason;
    }

    // 2) bucles (todas las herramientas)
    if (!reason) {
      const v = check(s, this.cfg, tool, sig, fam);
      if (v.blocked) {
        reason = v.reason;
        kind = "loop";
      }
    }

    if (reason) {
      s.blocks++;
      this.log({ event: "violation", kind, tool, sessionID, reason, mode: this.cfg.mode, blocks: s.blocks });
      if (this.cfg.mode === "block") {
        // una llamada bloqueada no se ejecuta: no cuenta como progreso ni se añade al historial,
        // salvo los bloqueos por bucle, que sí deben seguir sumando para escalar.
        if (kind === "loop") {
          s.loopBlocks = (s.loopBlocks ?? 0) + 1;
          record(s, this.cfg, tool, sig, fam, callID);
        }
        this.save();
        return kind === "scope" ? t("scope.message", { reason }, this.L) : blockMessage(this.cfg, s, reason);
      }
    }
    record(s, this.cfg, tool, sig, fam, callID);
    this.save();
    return undefined;
  }

  after(sessionID: string, tool: string, args: Record<string, unknown>, output: unknown, failed = false, callID?: string): void {
    this.withLock(() => {
      this.syncSession(sessionID);
      const s = this.session(sessionID);
      recordResult(s, tool, signature(tool, args, this.root), resultText(output), failed, callID);
      this.save();
    });
  }

  /** Red de seguridad fiable: archivos cambiados según git que violan el alcance. */
  gitCheck(): string[] {
    this.reload();
    try {
      // Un git colgado (index.lock viejo, FS de red) no debe congelar al agente.
      const out = execFileSync("git", ["status", "--porcelain", "-uall"], {
        cwd: this.root,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
        timeout: 5000,
      });
      const changed = out
        .split("\n")
        .filter(Boolean)
        .map((l) => l.slice(3).replace(/^.* -> /, "").replace(/^"|"$/g, ""))
        .filter((p) => !p.startsWith(".loopbreaker/"));
      const bad = gitViolations(this.cfg, changed);
      if (bad.length) this.log({ event: "git-violation", files: bad });
      return bad;
    } catch {
      // Sin git instalado o fuera de un repositorio: no hay red de seguridad que aplicar, y no es un error del plugin.
      return [];
    }
  }

  reset(sessionID?: string): void {
    this.withLock(() => {
      if (sessionID) {
        delete this.state.sessions[sessionID];
        this.touched.add(sessionID); // sin sesión en memoria, save() la borra también del disco
        this.savedOk.delete(sessionID);
      } else {
        this.state = { sessions: {} };
        this.touched.clear();
        this.savedOk.clear();
        this.clearAll = true; // limpiar todo, incluidas las sesiones de otros procesos
      }
      this.save();
    });
  }

  status(sessionID?: string): string {
    const c = this.cfg;
    const L = this.L;
    const lines = [
      t("status.line1", { mode: c.mode, repeats: c.maxConsecutiveRepeats, period: c.cycleMaxPeriod }, L),
      t("status.phase", { v: c.specFile ?? t("status.none", {}, L) }, L),
      t("status.allow", { v: c.scope.allowOnlyGlobs.join(", ") || "-" }, L),
      t("status.deny", { v: c.scope.denyGlobs.join(", ") || "-" }, L),
    ];
    const disk = this.readDisk();
    const sessions = { ...this.state.sessions, ...(disk?.sessions ?? {}) };
    const ids = sessionID ? [sessionID] : Object.keys(sessions);
    for (const id of ids) {
      const s = sessions[id];
      if (s) lines.push(t("status.session", { id, calls: s.entries.length, blocks: s.blocks }, L));
    }
    for (const w of c.warnings) lines.push(`⚠ ${w}`);
    if (this.lastError) lines.push(t("status.lastError", { n: this.errorCount, msg: this.lastError }, L));
    return lines.join("\n");
  }
}
