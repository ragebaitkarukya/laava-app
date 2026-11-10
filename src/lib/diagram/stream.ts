/**
 * Splits streamed model text into lines and routes them: drawing-language
 * lines (title/card/step/chips) go through the DiagramCompiler; raw protocol
 * event lines (scene.begin, object.add, ...) pass through unchanged. Both end
 * up as protocol JSON lines for SlipPadEventStream.
 */

import { DiagramCompiler } from './compile';

const DIAGRAM_LINES = new Set(['title', 'card', 'step', 'chips']);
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

  end(): void {
    const rest = this.buffer;
    this.buffer = '';
    this.handle(rest);
    this.compiler.end();
  }

  private handle(raw: string): void {
    const line = raw.trim();
    if (!line || FENCE.test(line) || line === 'NONE') return;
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
 * JSON.parse, then (only if that fails) retried after fixing slips models
 * make: curly quotes, trailing commas, and a stray quote after an array
 * (`"D":[0,-2]"}` was emitted the same way by two different models).
 */
export function parseLenient(line: string): unknown {
  try {
    return JSON.parse(line);
  } catch (err) {
    const repaired = line
      .replace(/[“”]/g, '"')
      .replace(/,\s*([}\]])/g, '$1')
      .replace(/\]"(?=\s*[,}\]])/g, ']');
    if (repaired === line) throw err;
    return JSON.parse(repaired);
  }
}
