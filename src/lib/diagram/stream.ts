/**
 * Splits streamed model text into lines and routes them: drawing-language
 * lines (title/card/step/chips) go through the DiagramCompiler; raw protocol
 * event lines (scene.begin, object.add, ...) pass through unchanged. Both end
 * up as protocol JSON lines for SlipPadEventStream.
 */

import { DiagramCompiler } from './compile';

const DIAGRAM_LINES = new Set(['title', 'plan', 'card', 'points', 'part', 'step', 'chips']);
const FENCE = /^```/;

export interface DiagramStreamIssue {
  line: string;
  error: string;
}

export class DiagramStream {
  private buffer = '';
  private readonly compiler: DiagramCompiler;

  constructor(
    private readonly emitLine: (protocolJson: string) => void,
    private readonly onIssue: (issue: DiagramStreamIssue) => void = () => {}
  ) {
    this.compiler = new DiagramCompiler((event) => emitLine(JSON.stringify(event)), onIssue);
  }

  push(chunk: string): void {
    this.buffer += chunk;
    let newline = this.buffer.indexOf('\n');
    while (newline !== -1) {
      this.handle(this.buffer.slice(0, newline));
      this.buffer = this.buffer.slice(newline + 1);
      newline = this.buffer.indexOf('\n');
    }
  }

  /** Forgets a line that was cut off before its end (the model is about to be asked for it again). */
  dropPartialLine(): void {
    this.buffer = '';
  }

  end(): void {
    const rest = this.buffer;
    this.buffer = '';
    this.handle(rest);
    this.compiler.end();
  }

  private handle(raw: string): void {
    const line = raw.trim();
    if (!line || FENCE.test(line) || line === 'NONE') return;
    const objects = splitObjects(line);
    if (objects.length > 1 || objects[0] !== line) {
      // Two lines run together (`{...}{...}`) or a line with trailing chatter: handle each object.
      for (const obj of objects) this.handle(obj);
      return;
    }
    let parsed: unknown;
    try {
      parsed = parseLenient(line);
    } catch (err) {
      this.onIssue({ line, error: `Invalid JSON: ${(err as Error).message}` });
      return;
    }
    const t = (parsed as { t?: unknown })?.t;
    if (typeof t === 'string' && DIAGRAM_LINES.has(t)) this.compiler.line(parsed, line);
    else this.emitLine(line);
  }
}

/**
 * The top-level `{...}` objects in a line (braces inside strings ignored).
 * Text outside objects is dropped once a complete object was found; a line
 * with no complete object comes back whole so its parse error is reported.
 */
export function splitObjects(line: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = -1;
  let inString = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inString) {
      if (ch === '\\') i++;
      else if (ch === '"') inString = false;
    } else if (ch === '"') inString = true;
    else if (ch === '{') {
      if (depth++ === 0) start = i;
    } else if (ch === '}' && depth > 0 && --depth === 0) out.push(line.slice(start, i + 1));
  }
  return out.length ? out : [line];
}

/**
 * JSON.parse, then (only if that fails) retried after fixing slips models
 * make: curly quotes, trailing commas, a stray quote after an array
 * (`"D":[0,-2]"}` was emitted the same way by two different models), and a
 * named point left unquoted in a list (`[[310,65],greater_curve_mid]`: a
 * stomach's whole outline was lost to it, gemini-3.6-flash, 2026-11-14), and a
 * named centre with its numbers left outside the brackets
 * (`"ellipse":"vac_c",110,85,10`: a plant cell's vacuole, nucleus and
 * mitochondria were lost to it, gemini-3-flash-preview, 2026-11-16).
 */
export function parseLenient(line: string): unknown {
  try {
    return JSON.parse(line);
  } catch (err) {
    const repaired = quoteBareNames(
      line
        .replace(/[“”]/g, '"')
        .replace(/,\s*([}\]])/g, '$1')
        .replace(/\]"(?=\s*[,}\]])/g, ']')
        .replace(/"(circle|ellipse|arc|star|squircle|superformula|spiral|branches)":\s*("[A-Za-z_]\w*")((?:\s*,\s*-?\d+(?:\.\d+)?)+)(?=\s*[,}])/g, '"$1":[$2$3]')
    );
    if (repaired === line) throw err;
    return JSON.parse(repaired);
  }
}

/** A bare word in a list or after a key (not true, false or null, and outside strings) quoted, as the name it was meant to be. */
export function quoteBareNames(line: string): string {
  let out = '';
  let inString = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inString) {
      out += ch;
      if (ch === '\\') out += line[++i] ?? '';
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }
    const word = /^[A-Za-z_][A-Za-z0-9_]*/.exec(line.slice(i))?.[0];
    if (word && /[[,:]\s*$/.test(out) && !['true', 'false', 'null'].includes(word)) {
      out += `"${word}"`;
      i += word.length - 1;
      continue;
    }
    out += ch;
  }
  return out;
}
