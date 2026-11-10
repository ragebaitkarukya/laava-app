import { describe, it, expect } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { SafeMarkdown, parseBlocks } from '../../src/components/chat/SafeMarkdown.tsx';

const html = (text: string) => renderToStaticMarkup(React.createElement(SafeMarkdown, { text }));

describe('SafeMarkdown', () => {
  it('renders bold, italic and inline code', () => {
    expect(html('a **bold** and *soft* `x()`')).toContain('<strong>bold</strong>');
    expect(html('a **bold** and *soft* `x()`')).toContain('<em>soft</em>');
    expect(html('a **bold** and *soft* `x()`')).toMatch(/<code[^>]*>x\(\)<\/code>/);
  });

  it('groups list items and keeps numbered vs bulleted lists apart', () => {
    expect(parseBlocks('1. one\n2. two\n- a\n- b')).toEqual([
      { kind: 'ol', items: ['one', 'two'] },
      { kind: 'ul', items: ['a', 'b'] },
    ]);
  });

  it('keeps fenced code verbatim', () => {
    expect(parseBlocks('```ts\nconst a = **1**;\n```')).toEqual([{ kind: 'code', text: 'const a = **1**;' }]);
  });

  it('never produces markup from model text', () => {
    const out = html('<img src=x onerror=alert(1)> **<script>alert(2)</script>**');
    expect(out).not.toMatch(/<img|<script/);
    expect(out).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(out).toContain('<strong>&lt;script&gt;alert(2)&lt;/script&gt;</strong>');
  });

  it('leaves unmatched markers as text', () => {
    expect(html('2 * 3 = 6 and a ** b')).toContain('2 * 3 = 6 and a ** b');
  });
});
