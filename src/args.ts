export interface ParsedArgs {
  positional: string[];
  flags: Set<string>;
  values: Record<string, string>;
}

const VALUE_FLAGS = new Set(["--target", "--lang"]);

/** `--target x`, `--target=x`, y banderas booleanas. */
export function parseArgs(argv: string[]): ParsedArgs {
  const positional: string[] = [];
  const flags = new Set<string>();
  const values: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] as string;
    if (!a.startsWith("--")) {
      positional.push(a);
      continue;
    }
    const eq = a.indexOf("=");
    if (eq !== -1) {
      values[a.slice(0, eq)] = a.slice(eq + 1);
    } else if (VALUE_FLAGS.has(a)) {
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith("--")) {
        values[a] = next;
        i++;
      } else {
        values[a] = "";
      }
    } else {
      flags.add(a);
    }
  }
  return { positional, flags, values };
}
