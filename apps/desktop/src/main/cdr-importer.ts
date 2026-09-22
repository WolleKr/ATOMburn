import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const CONVERSION_TIMEOUT_MS = 120_000;
const MAX_CDR_BYTES = 64 * 1024 * 1024;
const MAX_SVG_BYTES = 16 * 1024 * 1024;

interface CdrConverter {
  name: string;
  command: string;
  args: (input: string, output: string, directory: string) => string[];
}

const converters: CdrConverter[] = [
  { name: "Inkscape", command: "inkscape", args: (input, output) => [input, "--export-filename", output] },
  { name: "LibreOffice", command: "soffice", args: (input, _output, directory) => ["--headless", "--convert-to", "svg", "--outdir", directory, input] },
  { name: "LibreOffice", command: "libreoffice", args: (input, _output, directory) => ["--headless", "--convert-to", "svg", "--outdir", directory, input] },
  { name: "UniConvertor", command: "uniconvertor", args: (input, output) => [input, output] }
];

if (process.platform === "win32") {
  const programFiles = [process.env.ProgramFiles, process.env["ProgramFiles(x86)"]].filter((value): value is string => Boolean(value));
  for (const root of programFiles) {
    converters.push(
      { name: "Inkscape", command: join(root, "Inkscape", "bin", "inkscape.exe"), args: (input, output) => [input, "--export-filename", output] },
      { name: "LibreOffice", command: join(root, "LibreOffice", "program", "soffice.exe"), args: (input, _output, directory) => ["--headless", "--convert-to", "svg", "--outdir", directory, input] }
    );
  }
}

function conversionError(converter: CdrConverter, error: unknown): string {
  if (error && typeof error === "object" && "code" in error && (error as { code?: unknown }).code === "ENOENT") return `${converter.name} is not installed.`;
  return `${converter.name} could not convert the CDR file.`;
}

/**
 * Convert CDR through a locally installed vector converter. CDR is a proprietary,
 * versioned binary format; libcdr-backed converters are the interoperable path.
 * The converted SVG is still treated as untrusted and must pass importDocument's
 * existing XML limits and sanitizing rules.
 */
export async function convertCdrToSvg(sourcePath: string): Promise<Uint8Array> {
  const directory = await mkdtemp(join(tmpdir(), "atomburn-cdr-"));
  const input = join(directory, "input.cdr");
  const output = join(directory, "input.svg");
  const failures: string[] = [];
  try {
    const source = await readFile(sourcePath);
    if (source.byteLength > MAX_CDR_BYTES) throw new Error("CDR exceeds the 64 MiB import limit.");
    await writeFile(input, source);
    for (const converter of converters) {
      try {
        await execFileAsync(converter.command, converter.args(input, output, directory), { timeout: CONVERSION_TIMEOUT_MS, windowsHide: true, maxBuffer: 2 * 1024 * 1024 });
        const bytes = new Uint8Array(await readFile(output));
        if (!bytes.byteLength) throw new Error("converter produced an empty file");
        if (bytes.byteLength > MAX_SVG_BYTES) throw new Error("converted SVG exceeds the 16 MiB import limit");
        return bytes;
      } catch (error) {
        failures.push(conversionError(converter, error));
      }
    }
    throw new Error(`CDR import needs a local converter. Install LibreOffice, Inkscape, or UniConvertor and try again. Tried: ${[...new Set(failures)].join("; ")}`);
  } finally {
    await rm(directory, { recursive: true, force: true }).catch(() => undefined);
  }
}
