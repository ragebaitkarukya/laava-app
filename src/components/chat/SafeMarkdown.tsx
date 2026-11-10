/**
 * A small Markdown renderer for assistant replies that builds React elements
 * directly: model text is never turned into HTML, so it cannot inject markup
 * or scripts. Supports what chat replies actually use: paragraphs, #-headings,
 * bulleted and numbered lists, fenced code blocks, `code`, **bold**, *italic*.
 * Anything else is shown as plain text. LaTeX in prose (which chat models
 * emit anyway) is converted to Unicode; code is left exactly as written.
 */

import React from 'react';
import { plainMath } from './plainMath';

type Block =
  | { kind: 'p'; text: string }
  | { kind: 'h'; text: string }
  | { kind: 'ul' | 'ol'; items: string[] }
  | { kind: 'code'; text: string };

const BULLET = /^\s*[-*•]\s+(.*)$/;
const NUMBERED = /^\s*\d+[.)]\s+(.*)$/;
const HEADING = /^\s*#{1,6}\s+(.*)$/;
const FENCE = /^\s*```/;

export function parseBlocks(text: string): Block[] {
  const blocks: Block[] = [];
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  let para: string[] = [];
  const flush = () => {
    if (para.length) blocks.push({ kind: 'p', text: para.join('\n') });
    para = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (FENCE.test(line)) {
      flush();
      const code: string[] = [];
      for (i++; i < lines.length && !FENCE.test(lines[i]); i++) code.push(lines[i]);
      blocks.push({ kind: 'code', text: code.join('\n') });
      continue;
    }
    const heading = line.match(HEADING);
    const bullet = line.match(BULLET);
    const numbered = line.match(NUMBERED);
    if (heading) {
      flush();
      blocks.push({ kind: 'h', text: heading[1] });
    } else if (bullet || numbered) {
      flush();
      const kind = bullet ? 'ul' : 'ol';
      const last = blocks[blocks.length - 1];
      const item = (bullet ?? numbered)![1];
      if (last && last.kind === kind) last.items.push(item);
      else blocks.push({ kind, items: [item] });
    } else if (line.trim() === '') {
      flush();
    } else {
      para.push(line);
    }
  }
  flush();
  return blocks;
}

/** Inline spans: `code`, **bold**, *italic*. Unmatched markers stay as text. */
export function renderInline(text: string): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  const pattern = /`([^`]+)`|\*\*([^*]+)\*\*|\*([^*\s][^*]*)\*/g;
  let last = 0;
  let key = 0;
  for (const m of text.matchAll(pattern)) {
    if (m.index! > last) out.push(plainMath(text.slice(last, m.index)));
    if (m[1] !== undefined)
      out.push(
        <code key={key++} className="rounded bg-black/25 px-1 py-0.5 font-mono text-[12.5px]">
          {m[1]}
        </code>
      );
    else if (m[2] !== undefined) out.push(<strong key={key++}>{plainMath(m[2])}</strong>);
    else out.push(<em key={key++}>{plainMath(m[3])}</em>);
    last = m.index! + m[0].length;
  }
  if (last < text.length) out.push(plainMath(text.slice(last)));
  return out;
}

export const SafeMarkdown: React.FC<{ text: string }> = ({ text }) => (
  <div className="flex flex-col gap-2">
    {parseBlocks(text).map((block, i) => {
      switch (block.kind) {
        case 'h':
          return (
            <p key={i} className="font-semibold">
              {renderInline(block.text)}
            </p>
          );
        case 'ul':
        case 'ol': {
          const List = block.kind;
          return (
            <List key={i} className={`flex flex-col gap-1 pl-5 ${block.kind === 'ul' ? 'list-disc' : 'list-decimal'}`}>
              {block.items.map((item, j) => (
                <li key={j}>{renderInline(item)}</li>
              ))}
            </List>
          );
        }
        case 'code':
          return (
            <pre key={i} className="overflow-x-auto rounded-lg bg-black/30 p-2.5 font-mono text-[12.5px] leading-snug">
              <code>{block.text}</code>
            </pre>
          );
        default:
          return (
            <p key={i} className="whitespace-pre-wrap">
              {renderInline(block.text)}
            </p>
          );
      }
    })}
  </div>
);
