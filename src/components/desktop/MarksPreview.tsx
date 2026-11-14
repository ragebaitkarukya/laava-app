/**
 * A page for looking at marks drawn on the screen without the desktop (`/?phase=marks`, browser preview only):
 * a pretend screen (a novel page, code, an app with its buttons), a reply as the chat model would write it,
 * streamed through the real path (MarkSession: mark lines out, words found, marks placed, the pen drawing).
 *
 * The screen's words come from the page itself (each word's box, as Windows' text reader gives them on the
 * desktop), so the tests can check every mark against where the words really are.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { ScreenInk } from './ScreenInk';
import { listScreenText, type Look } from '../../lib/screen-marks/look';
import type { ScreenWord } from '../../lib/screen-marks/locate';
import { MarkSession } from '../../lib/screen-marks/session';
import type { Box } from '../../lib/screen-marks/place';

interface Scenario {
  name: string;
  ask: string;
  screen: () => React.ReactNode;
  /** The reply, as the model would write it; {L:word} is replaced by that word's line number on the page. */
  reply: string;
}

const NOVEL = [
  'The rain had not stopped for three days, and the house at the end of Larkspur Lane seemed to lean further into the hill with every hour.',
  'Eleanor kept the lamps lit long after supper, not because she was afraid of the dark but because the dark had lately grown impertinent, pressing its face against the windows like a curious neighbour.',
  'Her brother called it melancholy; the doctor, more expensively, called it a disposition. She called it nothing at all, and went on mending the quilt her grandmother had left unfinished, a labyrinth of indigo and ochre that refused to resolve into any pattern she could name.',
  'On the fourth morning a letter arrived, its envelope softened by the damp, its handwriting deliberate and unfamiliar. It was addressed to a woman who had died before Eleanor was born.',
];

/** A page of the novel, laid out as tests/desktop/check_screen_marks.mjs shows it on the real screen. */
const SCENARIO_NOVEL_PAGE = () => (
  <div style={{ background: '#f4efe6', height: '100%', fontFamily: 'Georgia, serif' }}>
    <div style={{ width: 760, boxSizing: 'content-box', margin: '0 auto', background: '#fffdf8', padding: '56px 64px', minHeight: '100%', boxShadow: '0 2px 12px #0002' }}>
      <h2 style={{ fontSize: 26, margin: '0 0 24px' }}>Chapter Seven</h2>
      {NOVEL.map((p, i) => (
        <p key={i} style={{ fontSize: 19, lineHeight: 1.7, color: '#222', margin: '0 0 18px' }}>
          {p}
        </p>
      ))}
    </div>
  </div>
);

const CODE = `export async function loadUser(id: string): Promise<User | null> {
  const response = await fetch(\`/api/users/\${id}\`);
  if (!response.ok) return null;
  const data = await response.json();
  return { id: data.id, name: data.name, email: data.mail };
}

function totalPrice(items: Item[]): number {
  let total = 0;
  for (const item of items) total += item.price;
  return total;
}`;

const SCENARIOS: Scenario[] = [
  {
    name: 'novel',
    ask: 'Mark the vocabulary and interesting words on this page',
    screen: () => SCENARIO_NOVEL_PAGE(),
    reply: `!circle {L:impertinent} "impertinent" = rude, too bold
!circle {L:melancholy} "melancholy" = deep sadness
!circle {L:labyrinth} "labyrinth" = a maze
!circle {L:ochre} "ochre" = earthy yellow
!underline {L:deliberate} "handwriting deliberate and unfamiliar"
!highlight {L:Larkspur} "Larkspur Lane"

I've circled four words worth learning, with their meanings beside them. The underlined phrase is a nice detail: careful handwriting from a stranger, the first hint of the mystery. Larkspur Lane is highlighted because it's where everything happens.`,
  },
  {
    // The reply AskLaava gave on the owner's screen (2026-11-14), where a note first ended up beside the wrong word.
    name: 'letter',
    ask: 'Circle the hard words and underline the sentence about the letter',
    screen: () => SCENARIO_NOVEL_PAGE(),
    reply: `!circle {L:impertinent} "impertinent" = rude/presumptuous
!circle {L:melancholy} "melancholy" = deep sadness
!circle {L:disposition} "disposition" = natural temperament
!circle {L:labyrinth} "labyrinth" = intricate maze
!underline {L:fourth} "On the fourth morning a letter arrived, its envelope softened by the damp, its handwriting deliberate and unfamiliar"

I've circled those tricky words for you and underlined the sentence about the mysterious letter.`,
  },
  {
    // Words of the user's own, written by hand in blank space (owner, 2026-11-14).
    name: 'write',
    ask: 'Write this on my screen: The best way to predict the future is to create it, one honest step at a time.',
    screen: () => SCENARIO_NOVEL_PAGE(),
    reply: `!write "The best way to predict the future is to create it, one honest step at a time."

Done, it's written on your screen.`,
  },
  {
    name: 'code',
    ask: "What's wrong in this code?",
    screen: () => (
      <div style={{ display: 'flex', height: '100%', background: '#1e1e1e', color: '#d4d4d4' }}>
        <div style={{ width: 260, background: '#252526', font: "13px 'Segoe UI', sans-serif", padding: 14, color: '#ccc', lineHeight: '24px' }}>
          <div>EXPLORER</div>
          <div>src</div>
          <div style={{ paddingLeft: 14 }}>api.ts</div>
          <div style={{ paddingLeft: 14 }}>users.ts</div>
          <div style={{ paddingLeft: 14 }}>cart.ts</div>
          <div>package.json</div>
        </div>
        <pre style={{ margin: 0, padding: '28px 32px', font: "15px/24px Consolas, 'Courier New', monospace" }}>{CODE}</pre>
      </div>
    ),
    reply: `!circle {L:data.mail} "data.mail" = should be data.email
!underline {L:item.price} "total += item.price" = forgets the quantity

Two things. On the return line it reads data.mail, but the field is email, so every user comes back without one. And totalPrice adds each item's price once, ignoring how many were bought; it should be item.price * item.quantity.`,
  },
  {
    name: 'app',
    ask: 'Where is the export button? And where are the settings?',
    screen: () => (
      <div style={{ height: '100%', background: '#f3f3f3', fontFamily: "'Segoe UI', sans-serif" }}>
        <div style={{ height: 34, background: '#fff', display: 'flex', gap: 20, alignItems: 'center', padding: '0 14px', fontSize: 13, borderBottom: '1px solid #ddd' }}>
          {['File', 'Edit', 'View', 'Insert', 'Format', 'Tools', 'Help'].map((m) => (
            <span key={m}>{m}</span>
          ))}
          <span style={{ flex: 1 }} />
          <span data-thing="gear settings icon top right" style={{ fontSize: 20, lineHeight: 1 }}>⚙</span>
        </div>
        <div style={{ display: 'flex', gap: 8, padding: '10px 14px', background: '#fafafa', borderBottom: '1px solid #ddd' }}>
          {['New', 'Open', 'Save', 'Export', 'Share', 'Print', 'Undo', 'Redo'].map((b) => (
            <button key={b} type="button" style={{ font: "12px 'Segoe UI', sans-serif", padding: '5px 12px', border: '1px solid #ccc', borderRadius: 4, background: '#fff' }}>
              {b}
            </button>
          ))}
        </div>
        <div style={{ padding: 28, fontSize: 14, color: '#444' }}>Canvas 1280 × 720</div>
      </div>
    ),
    reply: `!box {L:Export} "Export"
!arrow {L:Export} "Export" = click here
!circle area "the gear icon, top right"

The Export button is in the toolbar, fifth from the left. The settings are behind the gear at the far top right.`,
  },
  {
    // A picture with no labels, labelled where it is (owner, 2026-11-14: "label it" on a heart picture).
    name: 'picture',
    ask: 'Label it',
    screen: () => (
      <div style={{ height: '100%', background: '#eef1f4', display: 'grid', placeItems: 'center' }}>
        <svg viewBox="170 40 280 290" width={560} height={580} style={{ background: '#fff', borderRadius: 12, boxShadow: '0 2px 12px #0002' }} data-thing="whole picture">
          <path data-thing="heart wall" d="M 300 122 Q 268 80 228 94 Q 180 112 186 170 Q 194 250 312 314 Q 420 250 418 168 Q 420 110 372 94 Q 332 82 300 122 Z" fill="#fde2e2" stroke="#b91c1c" strokeWidth={3} />
          <path data-thing="vena cava" d="M 216 54 L 216 144" stroke="#2563eb" strokeWidth={12} strokeLinecap="round" />
          <ellipse data-thing="right atrium" cx={248} cy={162} rx={36} ry={26} fill="#bfdbfe" stroke="#2563eb" strokeWidth={2} />
          <path data-thing="right ventricle" d="M 212 200 Q 216 255 296 290 Q 288 240 288 200 Q 250 192 212 200 Z" fill="#bfdbfe" stroke="#2563eb" strokeWidth={2} />
          <path data-thing="pulmonary artery" d="M 286 136 Q 286 84 250 80" stroke="#2563eb" strokeWidth={10} fill="none" strokeLinecap="round" />
          <path data-thing="pulmonary veins" d="M 442 150 L 388 156 M 442 173 L 388 170" stroke="#dc2626" strokeWidth={6} strokeLinecap="round" />
          <ellipse data-thing="left atrium" cx={354} cy={162} rx={34} ry={25} fill="#fecaca" stroke="#dc2626" strokeWidth={2} />
          <path data-thing="left ventricle" d="M 316 200 Q 310 245 320 294 Q 400 255 394 200 Q 355 192 316 200 Z" fill="#fecaca" stroke="#dc2626" strokeWidth={2} />
          <path data-thing="aorta" d="M 318 136 Q 316 64 354 66 Q 386 68 388 110" stroke="#dc2626" strokeWidth={11} fill="none" strokeLinecap="round" />
        </svg>
      </div>
    ),
    reply: `!label area "the vena cava, the blue vessel coming down at the top left" = Vena cava
!label area "the right atrium, the upper chamber on the left" = Right atrium
!label area "the right ventricle, the lower chamber on the left" = Right ventricle
!label area "the pulmonary artery, the blue arch at the top" = Pulmonary artery
!label area "the aorta, the red arch at the top right" = Aorta
!label area "the left atrium, the upper chamber on the right" = Left atrium
!label area "the left ventricle, the lower chamber on the right" = Left ventricle
!label area "the pulmonary veins, coming in from the right" = Pulmonary veins

I've labelled the heart: blue is the side that carries blood from the body to the lungs, red the side that sends it out to the body.`,
  },
];

/** Every word on the pretend screen with its box, numbered by line as the reader would. */
function wordsOf(root: HTMLElement): ScreenWord[] {
  const found: { text: string; box: DOMRect; block: Element }[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const block = node.parentElement?.closest('p,div,pre,h2,button,span') ?? root;
    for (const m of node.textContent!.matchAll(/\S+/g)) {
      const range = document.createRange();
      range.setStart(node, m.index!);
      range.setEnd(node, m.index! + m[0].length);
      for (const box of range.getClientRects()) if (box.width > 1) found.push({ text: m[0], box, block });
    }
  }
  // A line is the words of one block at one height (the reader keeps a sidebar and the code apart).
  const keyOf = (w: (typeof found)[number]) => `${Math.round(w.box.top / 6)}:${found.findIndex((f) => f.block === w.block)}`;
  const lines = [...new Set(found.map(keyOf))].sort((a, b) => {
    const [ya, ba] = a.split(':').map(Number);
    const [yb, bb] = b.split(':').map(Number);
    return ya - yb || found[ba].box.left - found[bb].box.left;
  });
  return found.map((w) => {
    // The letters' box rather than the line's: as tall as the font, as the reader gives it.
    const h = w.box.height * 0.62;
    return { text: w.text, x: w.box.left, y: w.box.top + w.box.height * 0.22, w: w.box.width, h, line: lines.indexOf(keyOf(w)) + 1 };
  });
}

export default function MarksPreview() {
  const screenRef = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(() => Math.max(0, SCENARIOS.findIndex((s) => s.name === new URLSearchParams(window.location.search).get('scene'))));
  const [shown, setShown] = useState('');
  const [run, setRun] = useState(0);
  const scenario = SCENARIOS[index];

  const play = useCallback(() => {
    const root = screenRef.current;
    if (!root) return () => {};
    const words = wordsOf(root);
    const look: Look = { image: '', words, listing: listScreenText(words), shown: { x: 0, y: 0, w: window.innerWidth, h: window.innerHeight }, screen: { w: window.innerWidth, h: window.innerHeight } };
    const pointAt = async (things: readonly string[]): Promise<(Box | null)[]> =>
      things.map((thing) => {
        const all = [...root.querySelectorAll<HTMLElement | SVGElement>('[data-thing]')];
        // The thing named in full first ("the right atrium, upper left" is the right atrium, not the left one).
        const el =
          all.find((e) => thing.includes(e.dataset.thing!)) ??
          all.find((e) => thing.split(/\W+/).filter((t) => t.length > 3).some((t) => e.dataset.thing!.includes(t)));
        if (!el) return null;
        const r = el.getBoundingClientRect();
        const box: Box = { x: r.left, y: r.top, w: r.width, h: r.height };
        // A vessel drawn as a line: a spot half way along it, as the pointing model gives one on the thing itself.
        if (el instanceof SVGGeometryElement && (el.getAttribute('fill') ?? 'none') === 'none') {
          const p = el.getPointAtLength(el.getTotalLength() / 2);
          const m = el.getScreenCTM()!;
          box.point = [m.a * p.x + m.c * p.y + m.e, m.b * p.x + m.d * p.y + m.f];
        }
        return box;
      });
    const lineOf = (word: string) => words.find((w) => w.text.includes(word))?.line ?? 1;
    const reply = scenario.reply.replace(/\{L:([^}]+)\}/g, (_m, word: string) => String(lineOf(word)));
    const session = new MarkSession(look, pointAt);
    (window as unknown as { __marksPreview?: unknown }).__marksPreview = { words, session };
    setShown('');
    let i = 0;
    const timer = window.setInterval(() => {
      const piece = reply.slice(i, i + 5);
      i += 5;
      const text = piece ? session.push(piece) : session.end();
      if (text) setShown((s) => s + text);
      if (!piece) window.clearInterval(timer);
    }, 14);
    return () => window.clearInterval(timer);
  }, [scenario]);

  useEffect(() => play(), [play, run]);

  return (
    <div className="relative h-screen w-screen overflow-hidden" data-marks-preview={scenario.name}>
      <div ref={screenRef} className="absolute inset-0">
        {scenario.screen()}
      </div>
      <ScreenInk />
      <div className="absolute bottom-5 right-5 w-[360px] rounded-2xl bg-black/90 p-4 text-[13px] leading-relaxed text-white shadow-xl">
        <div className="mb-2 rounded-xl bg-white px-3 py-2 text-black">{scenario.ask}</div>
        <div data-reply className="whitespace-pre-wrap">{shown}</div>
        <div className="mt-3 flex gap-2">
          {SCENARIOS.map((s, i) => (
            <button key={s.name} type="button" className={`rounded-full px-3 py-1 text-[12px] ${i === index ? 'bg-white text-black' : 'bg-white/15'}`} onClick={() => (i === index ? setRun((n) => n + 1) : setIndex(i))}>
              {s.name}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
