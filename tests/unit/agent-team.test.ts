import { describe, it, expect } from 'vitest';
import { AGENT_SYSTEM_PROMPT, AgentHub, CALLS_PER_TASK } from '../../src/lib/agents/agent-hub.ts';
import type { AgentMessage, CompleteTurn, ModelTurn } from '../../src/lib/agents/agent-model.ts';
import type { ActivityKind, AgentTool } from '../../src/lib/agents/tools.ts';
import { SKILLS } from '../../src/lib/agents/skills/index.ts';
import { LEAD_ONLY, TEAM_TURNS, memberTurns, planTeam } from '../../src/lib/agents/team.ts';

const tick = () => new Promise((r) => setTimeout(r, 0));
async function until(check: () => boolean): Promise<void> {
  for (let i = 0; i < 1000 && !check(); i++) await tick();
  if (!check()) throw new Error('timed out waiting');
}

const calls = (...list: [name: string, args: Record<string, unknown>][]): ModelTurn => ({
  message: { role: 'assistant', content: null, tool_calls: list.map(([name, args], i) => ({ id: `c${i}`, type: 'function' as const, function: { name, arguments: JSON.stringify(args) } })) },
  text: '',
  calls: list.map(([name, args], i) => ({ id: `c${i}`, name, args })),
  model: 'fake',
  ms: 1,
});
const says = (text: string): ModelTurn => ({ message: { role: 'assistant', content: text }, text, calls: [], model: 'fake', ms: 1 });

const fake = (name: string, kind: ActivityKind, run?: AgentTool['run']): AgentTool => ({
  name,
  app: 'Files',
  kind,
  description: name,
  parameters: { type: 'object', properties: {}, required: [] },
  describe: (args) => `Doing ${name}${typeof args.path === 'string' ? ` ${args.path}` : ''}`,
  run: run ?? (async () => ({ summary: `Did ${name}`, data: {} })),
});
const writeFile = fake('write_file', 'write', async (args) => ({ summary: `Wrote ${String(args.path)}`, data: { path: args.path } }));
const readFile = fake('read_file', 'read', async (args) => ({ summary: `Read ${String(args.path)}`, data: { text: '<h1>Play loud.</h1>' } }));
const webSearch = fake('web_search', 'search', async () => ({ summary: 'Found 5 results', data: { results: [] } }));
const TOOLS = [writeFile, readFile, webSearch];

interface Seen {
  who: string;
  turn: number;
  messages: AgentMessage[];
  tools: string[];
}

/** A model for a lead and its team: each conversation is told apart by its system prompt (a member's brief names it). */
function teamModel(script: (who: string, turn: number, messages: readonly AgentMessage[]) => ModelTurn | Promise<ModelTurn>) {
  const seen: Seen[] = [];
  const turns = new Map<string, number>();
  const complete: CompleteTurn = async (messages, tools) => {
    const who = String(messages[0].content).match(/^You are the .+? \(([a-z0-9-]+)\) on a small AskLaava team/)?.[1] ?? 'lead';
    const turn = turns.get(who) ?? 0;
    turns.set(who, turn + 1);
    seen.push({ who, turn, messages: messages.map((m) => ({ ...m })), tools: tools.map((t) => t.name) });
    return script(who, turn, messages);
  };
  return { complete, seen, of: (who: string) => seen.filter((s) => s.who === who) };
}

const lastTool = (messages: readonly AgentMessage[]) => [...messages].reverse().find((m) => m.role === 'tool')?.content ?? '';
const persona = (stance: string, frameworks: string[]) => ({ stance, frameworks, trade_off: 'When speed conflicts with quality, choose quality.', character: 'Upbeat, talks like a creator to their fans.' });
const member = (id: string, title: string, wave: number, tools: string[], more: Record<string, unknown> = {}) => ({
  id,
  title,
  mission: `Deliver the ${title.toLowerCase()} part.`,
  persona: persona('Convergent Builder', [`${title} framework`]),
  scope_in: `The ${title.toLowerCase()} part`,
  scope_out: 'Everything else',
  deliverable: 'Inline in the packet',
  quality_bar: ['No placeholder text'],
  tools,
  wave,
  ...more,
});

const SITE = {
  intent: 'A one-page site for a gaming creator in Desktop/Creator site: index.html and style.css; section ids hero, videos, contact.',
  assumptions: ['Dark theme', 'No form backend'],
  topology: 'T2',
  members: [
    member('brand-copy-strategist', 'Copywriter', 1, ['web_search'], { persona: persona('Divergent Explorer', ['StoryBrand', 'JTBD']) }),
    member('visual-system-designer', 'Designer', 1, [], { persona: persona('Convergent Builder', ['Swiss grid', 'WCAG 2.2 AA']) }),
    member('frontend-builder', 'Coder', 2, ['write_file', 'read_file'], { inputs: 'The wave 1 packets on the board' }),
  ],
};

describe('a big task done by a team', () => {
  it('loads the team skill, runs the members in waves that build on each other, and ends with the lead’s own words', async () => {
    let active = 0;
    let mostAtOnce = 0;
    const { complete, seen, of } = teamModel(async (who, turn) => {
      if (who === 'lead') return [calls(['use_skill', { name: 'team' }]), calls(['run_team', SITE]), says('Made your site in Desktop/Creator site.\nIt opens in Chrome.')][turn];
      active++;
      mostAtOnce = Math.max(mostAtOnce, active);
      await tick();
      active--;
      if (who === 'brand-copy-strategist') return turn === 0 ? calls(['post_to_team', { text: 'Headline locked: Play loud.', to: 'frontend-builder' }]) : says('I-PASS: brand-copy-strategist\n1. STATUS: COMPLETED\n3. DELIVERABLE: hero headline "Play loud."');
      if (who === 'visual-system-designer') return says('I-PASS: visual-system-designer\n1. STATUS: COMPLETED\n3. DELIVERABLE: palette #0B0B0F and #FF3D00');
      return turn === 0
        ? calls(['write_file', { path: 'Desktop/Creator site/index.html', content: '<h1>Play loud.</h1>' }], ['write_file', { path: 'Desktop/Creator site/style.css', content: 'body{background:#0B0B0F}' }])
        : says('I-PASS: frontend-builder\n1. STATUS: COMPLETED\n3. DELIVERABLE: Desktop/Creator site/index.html, style.css');
    });
    const hub = new AgentHub(complete, TOOLS);
    expect(await hub.tryStart("I'm a content creator, make me a website")).toEqual({ job: 1, jobs: [1] });
    await until(() => hub.getJob(1)?.status !== 'running');
    const job = hub.getJob(1)!;

    // The skill first, and run_team only once it is loaded.
    const lead = of('lead');
    expect(lead[0].tools).toContain('use_skill');
    expect(lead[0].tools).not.toContain('run_team');
    expect(lead[1].tools).toContain('run_team');
    expect(lastTool(lead[1].messages)).toContain('TEAM SKILL');

    // Each member starts blank: its brief with the whole roster, then its look at the board (so the server takes its turns as part of this task).
    const copy = of('brand-copy-strategist')[0];
    expect(copy.messages.map((m) => m.role)).toEqual(['system', 'user', 'assistant', 'tool']);
    const brief = String(copy.messages[0].content);
    expect(brief).toContain("THE USER ASKED: I'm a content creator, make me a website");
    expect(brief).toContain('Coder (frontend-builder), wave 2');
    expect(brief).toContain('Designer (visual-system-designer), wave 1');
    expect(brief).toContain('CHARACTER: Upbeat, talks like a creator to their fans.');
    expect(brief).toContain('SHARED ASSUMPTIONS (treat them as facts):\n- Dark theme');
    expect(brief).toContain('I-PASS: brand-copy-strategist');
    expect(copy.tools).toEqual(['web_search', 'read_team_board', 'post_to_team']);
    for (const s of seen.filter((s) => s.who !== 'lead')) for (const name of LEAD_ONLY) expect(s.tools).not.toContain(name);

    // Wave 1 side by side, wave 2 only after it, seeing wave 1's packets and posts on the board.
    expect(mostAtOnce).toBe(2);
    const coder = of('frontend-builder');
    const coderFirst = seen.indexOf(coder[0]);
    expect(seen.findLastIndex((s) => s.who === 'brand-copy-strategist')).toBeLessThan(coderFirst);
    expect(seen.findLastIndex((s) => s.who === 'visual-system-designer')).toBeLessThan(coderFirst);
    const board = lastTool(coder[0].messages);
    expect(board).toContain('hero headline \\"Play loud.\\"');
    expect(board).toContain('palette #0B0B0F');
    expect(board).toContain('Copywriter (brand-copy-strategist) to frontend-builder: Headline locked: Play loud.');

    // Every packet goes back to the lead, who writes the result.
    const result = JSON.parse(lastTool(lead[2].messages)).result;
    expect(result.packets.map((p: { member: string; status: string }) => [p.member, p.status])).toEqual([
      ['Copywriter (brand-copy-strategist)', 'reported'],
      ['Designer (visual-system-designer)', 'reported'],
      ['Coder (frontend-builder)', 'reported'],
    ]);
    expect(result.packets[2].packet).toContain('I-PASS: frontend-builder');
    expect(result.posts).toEqual(['Copywriter (brand-copy-strategist) to frontend-builder: Headline locked: Play loud.']);
    expect(job).toMatchObject({ status: 'done', result: 'Made your site in Desktop/Creator site.\nIt opens in Chrome.' });

    // The team is seen only as steps on the job's own trail, each member's with its title in front.
    expect(job.steps.map((s) => [s.label, s.status])).toEqual([
      ['Worked out how to go about it', 'done'],
      ['Heard back from Copywriter, Designer, Coder', 'done'],
      ['Copywriter · Told Coder: Headline locked: Play loud.', 'done'],
      ['Coder · Wrote Desktop/Creator site/index.html', 'done'],
      ['Coder · Wrote Desktop/Creator site/style.css', 'done'],
    ]);
  });

  it('offers skills in one short line of the prompt, and refuses one that does not exist', async () => {
    expect(AGENT_SYSTEM_PROMPT).toContain('load it with use_skill first and follow it. "team": a big task with several distinct parts');
    expect(SKILLS.map((s) => s.id)).toEqual(['team']);
    const { complete, of } = teamModel((who, turn) => [calls(['use_skill', { name: 'cooking' }]), says('Could not load it.')][turn]);
    const hub = new AgentHub(complete, TOOLS);
    hub.start('plan a feast');
    await until(() => hub.getJob(1)?.status !== 'running');
    expect(lastTool(of('lead')[1].messages)).toContain('There is no skill \\"cooking\\". Skills: team.');
    expect(of('lead')[1].tools).not.toContain('run_team');
  });

  // Live, 2026-11-16: gpt-oss-120b never called use_skill for "make me a website for my bakery"; it wrote one file alone.
  it('loads the team skill itself for a plainly big request when the model went straight to work', async () => {
    const { complete, of } = teamModel((who, turn) =>
      [calls(['write_file', { path: 'Desktop/Bakery/index.html', content: '<h1>Hi</h1>' }]), calls(['run_team', SITE]), says('Made your bakery site.')][turn] ?? says('I-PASS: x\n1. STATUS: COMPLETED')
    );
    const hub = new AgentHub(complete, TOOLS);
    await hub.tryStart('make me a website for my bakery Sweet Crumbs, with our menu and how to order');
    await until(() => hub.getJob(1)?.status !== 'running');
    const job = hub.getJob(1)!;
    // The model's own first plan (writing the page alone) is set aside: nothing was written before the skill.
    expect(job.steps[0]).toMatchObject({ label: 'Worked out how to go about it', status: 'done' });
    expect(job.steps.some((s) => s.label === 'Doing write_file Desktop/Bakery/index.html' || s.label === 'Wrote Desktop/Bakery/index.html')).toBe(false);
    const lead = of('lead');
    expect(lastTool(lead[1].messages)).toContain('TEAM SKILL');
    expect(lead[1].tools).toContain('run_team');
    expect(job).toMatchObject({ status: 'done', result: 'Made your bakery site.' });
  });

  it('cues the team skill only for something to make that has several parts', async () => {
    const { cuedSkill } = await import('../../src/lib/agents/skills/index.ts');
    const cued = (request: string) => cuedSkill(request)?.id ?? null;
    for (const big of [
      'make me a website for my bakery',
      "I'm a content creator, build me a web site",
      'create a landing page for my app',
      'plan a 3 day trip to Jaipur under 20,000 rupees',
      'make an itinerary for Goa',
      'write a business plan for my cafe',
      'put together a launch plan for my course',
      'help me set up a youtube channel about cooking',
    ])
      expect(cued(big), big).toBe('team');
    for (const small of ['open the youtube website', 'create an event tomorrow at 5', 'open my report.docx', 'what is a website?', 'launch vs code', 'close spotify', 'make a playlist', 'plan'])
      expect(cued(small), small).toBeNull();
  });

  it('leaves the model alone when it loaded the skill itself, or when the request is small', async () => {
    const { complete, of } = teamModel((who, turn) => [calls(['write_file', { path: 'Desktop/notes.txt', content: 'hi' }]), says('Saved it.')][turn]);
    const hub = new AgentHub(complete, TOOLS);
    await hub.tryStart('save a note on my desktop that says hi');
    await until(() => hub.getJob(1)?.status !== 'running');
    expect(hub.getJob(1)!.steps.map((s) => s.label)).toEqual(['Wrote Desktop/notes.txt']);
    expect(of('lead')[1].tools).not.toContain('run_team');
  });
});

describe('the rules the engine keeps', () => {
  it('lets one member per wave change things: the others are made read-only, and are told so', async () => {
    const roster = {
      intent: 'A small site.',
      topology: 'T1',
      members: [
        member('frontend-builder', 'Coder', 1, ['write_file', 'read_file']),
        member('css-stylist', 'Stylist', 1, ['write_file', 'read_file']),
        member('docs-writer', 'Writer', 2, ['write_file']),
      ],
    };
    const { complete, of } = teamModel((who, turn) => {
      if (who === 'lead') return [calls(['use_skill', { name: 'team' }]), calls(['run_team', roster]), says('Done.')][turn];
      // A member that tries a tool it was not given gets a failed step, not the tool.
      if (who === 'css-stylist' && turn === 0) return calls(['write_file', { path: 'Desktop/Site/style.css' }], ['run_team', roster]);
      return says(`I-PASS: ${who}\n1. STATUS: COMPLETED`);
    });
    const hub = new AgentHub(complete, TOOLS);
    hub.start('make me a small site');
    await until(() => hub.getJob(1)?.status !== 'running');

    expect(of('frontend-builder')[0].tools).toEqual(['write_file', 'read_file', 'read_team_board', 'post_to_team']);
    expect(of('css-stylist')[0].tools).toEqual(['read_file', 'read_team_board', 'post_to_team']);
    expect(of('docs-writer')[0].tools).toEqual(['write_file', 'read_team_board', 'post_to_team']);
    expect(String(of('css-stylist')[0].messages[0].content)).toContain('Your tools were cut to looking and reading: Coder (frontend-builder) is the one writer in wave 1');
    const result = JSON.parse(lastTool(of('lead')[2].messages)).result;
    expect(result.notes).toEqual(['css-stylist: made read-only (Coder (frontend-builder) is the one writer in wave 1; post what you would write to it); it cannot use write_file.']);
    const job = hub.getJob(1)!;
    expect(job.steps.filter((s) => s.label.startsWith('Stylist')).map((s) => [s.label, s.status])).toEqual([
      ['Stylist · Tried “write_file”, which it cannot do', 'failed'],
      ['Stylist · Tried “run_team”, which it cannot do', 'failed'],
    ]);
    // Reaching for a tool it was not given changed nothing, so the job is not failed for it.
    expect(job).toMatchObject({ status: 'done', result: 'Done.' });
  });

  it('keeps a verifier read-only and blind to the others’ work', async () => {
    const roster = {
      intent: 'A small site.',
      topology: 'T2',
      members: [member('frontend-builder', 'Coder', 1, ['write_file']), member('clean-context-verifier', 'Tester', 2, ['write_file', 'read_file'], { persona: persona('Zero-Context Skeptical Critic', ['WCAG 2.2 AA']) })],
    };
    const { complete, of } = teamModel((who, turn) => {
      if (who === 'lead') return [calls(['use_skill', { name: 'team' }]), calls(['run_team', roster]), says('Done.')][turn];
      if (who === 'frontend-builder') return turn === 0 ? calls(['post_to_team', { text: 'Wrote it all in one file.' }]) : says('I-PASS: frontend-builder\nSECRET BUILD TRACE');
      return says('I-PASS: clean-context-verifier\n3. DELIVERABLE: VERDICT: PASS');
    });
    const hub = new AgentHub(complete, TOOLS);
    hub.start('make me a small site');
    await until(() => hub.getJob(1)?.status !== 'running');

    const verifier = of('clean-context-verifier')[0];
    expect(verifier.tools).toEqual(['read_file', 'read_team_board', 'post_to_team']);
    const brief = String(verifier.messages[0].content);
    expect(brief).toContain('Premortem: assume it is six months from now');
    expect(brief).toContain('VERDICT: PASS, PASS_WITH_MINOR_NITS or FAIL_REQUIRES_REVISION');
    const board = JSON.parse(lastTool(verifier.messages)).result;
    expect(board.posts).toEqual([]);
    expect(board.packets).toEqual([]);
    expect(JSON.stringify(board)).not.toContain('SECRET BUILD TRACE');
    expect(JSON.parse(lastTool(of('lead')[2].messages)).result.notes).toEqual(['clean-context-verifier: made read-only (a verifier only looks and reports); it cannot use write_file.']);
  });

  it('checks the roster: at most three members, unique ids, a mission each, only tools a member may have', () => {
    const available = [...TOOLS, fake('ask_user', 'look'), fake('use_skill', 'look'), fake('run_team', 'app')];
    expect(() => planTeam({ members: [] }, available)).toThrow(/at least one member/);
    expect(() => planTeam({ members: Array.from({ length: 4 }, (_, i) => member(`m-${i}`, `M${i}`, 1, [])) }, available)).toThrow(/at most 3 members; you gave 4/);
    expect(() => planTeam({ members: [member('coder', 'Coder', 1, []), member('Coder', 'Other', 1, [])] }, available)).toThrow(/Two members have the id "coder"/);
    expect(() => planTeam({ members: [{ id: 'x', title: 'X' }] }, available)).toThrow(/"x" has no mission/);

    const plan = planTeam({ topology: 't2', members: [member('Lead Researcher!', 'Researcher', 5, ['web_search', 'ask_user', 'run_team', 'use_skill', 'teleport']), member('budget-auditor', 'Money', 9, ['web_search']), member('copywriter', 'Copy', 2, [], { persona: persona('critical but warm', []) })] }, available);
    expect(plan.topology).toBe('T2');
    expect(plan.members.map((m) => [m.id, m.wave, m.verifier, m.tools])).toEqual([
      ['lead-researcher', 2, false, ['web_search']],
      ['budget-auditor', 3, true, ['web_search']],
      ['copywriter', 1, false, []],
    ]);
    expect(plan.waves).toBe(3);
    expect(plan.notes).toEqual(['lead-researcher: left out ask_user, run_team, use_skill, teleport, which a member cannot have.']);
  });

  it('makes every member read-only in T3 (the lead writes) and T4 (members only answer)', () => {
    for (const topology of ['T3', 'T4']) {
      const plan = planTeam({ topology, members: [member('mapper', 'Mapper', 1, ['read_file', 'write_file']), member('drafter', 'Drafter', 1, ['write_file'])] }, TOOLS);
      expect(plan.members.map((m) => m.tools)).toEqual([['read_file'], []]);
    }
  });

  it('splits 20 member turns evenly, 2 to 8 each, keeping a share for a verifier when there is none', () => {
    expect(TEAM_TURNS).toBe(20);
    expect(memberTurns(20, 4, true)).toBe(5);
    expect(memberTurns(20, 3, false)).toBe(5);
    expect(memberTurns(20, 2, false)).toBe(6);
    expect(memberTurns(20, 1, true)).toBe(8);
    expect(memberTurns(20, 6, true)).toBe(3);
    expect(memberTurns(20, 6, false)).toBe(2);
    expect(memberTurns(6, 3, false)).toBe(2);
    expect(() => memberTurns(7, 4, true)).toThrow('Only 7 member turns are left for this task: run at most 3 members, or finish it yourself.');
    expect(() => memberTurns(1, 1, true)).toThrow(/used up/);
  });

  it('a member out of turns comes back PARTIAL_BLOCKED with what it got done; a job hires three members in all', async () => {
    const roster = {
      intent: 'A channel plan.',
      topology: 'T1',
      members: [member('endless-researcher', 'Researcher', 1, ['web_search']), member('scripter', 'Scripter', 1, [])],
    };
    const { complete, of } = teamModel((who, turn) => {
      const again = { ...roster, members: [member('second-a', 'A', 1, [])] };
      const third = { ...roster, members: [member('third-a', 'A3', 1, [])] };
      if (who === 'lead') return [calls(['use_skill', { name: 'team' }]), calls(['run_team', roster]), calls(['run_team', again]), calls(['run_team', third]), calls(['write_file', { path: 'Desktop/plan.txt', content: 'The plan.' }]), says('Here is your plan.')][turn];
      if (who === 'endless-researcher') return { ...calls(['web_search', { query: `niche ${turn}` }]), text: `Still looking, round ${turn}.` };
      return says(`I-PASS: ${who}\n1. STATUS: COMPLETED`);
    });
    const hub = new AgentHub(complete, TOOLS);
    hub.start('plan my channel');
    await until(() => hub.getJob(1)?.status !== 'running');

    const researcher = of('endless-researcher');
    expect(researcher).toHaveLength(6);
    expect(researcher[5].messages.at(-1)).toEqual({ role: 'user', content: 'This is your last turn. Reply now with your I-PASS packet, with no tool calls.' });
    expect(researcher[4].messages.at(-1)?.role).toBe('tool');
    expect(String(researcher[0].messages[0].content)).toContain('BUDGET: 6 turns at most');

    const lead = of('lead');
    const first = JSON.parse(lastTool(lead[2].messages)).result;
    expect(first.turns).toEqual({ each: 6, used: 7, left_for_members: 13 });
    const packet = first.packets[0];
    expect(packet.status).toBe('out of turns');
    expect(packet.packet).toContain('I-PASS: endless-researcher (written by AskLaava: the member did not finish its packet)');
    expect(packet.packet).toContain('1. STATUS: PARTIAL_BLOCKED. CONFIDENCE: LOW, because it ran out of its 6 turns before it finished.');
    expect(packet.packet).toContain('2. FINDINGS: Still looking, round 5.');
    // Only five searches ran: the last turn's call is not run, as there is no turn left to read it.
    expect(hub.getJob(1)!.steps.filter((s) => s.label === 'Researcher · Found 5 results')).toHaveLength(5);

    // A later team shares what is left (13 turns, 1 member and no verifier: 6), and makes three members in all.
    const second = JSON.parse(lastTool(lead[3].messages)).result;
    expect(second.turns).toEqual({ each: 6, used: 1, left_for_members: 12 });
    // A fourth member is refused (owner, 2026-11-16: at most three, so the free models are not exhausted).
    expect(lastTool(lead[4].messages)).toContain('This job has had its 3 members already: do the rest yourself.');
    expect(of('third-a')).toHaveLength(0);
    // The lead does that part itself, and the refused team does not make the job a failure.
    expect(hub.getJob(1)).toMatchObject({ status: 'done', result: 'Here is your plan.' });
  });

  it('stops a job before it makes more model calls than the server allows a task', async () => {
    const roster = { intent: 'x', topology: 'T1', members: [member('a', 'A', 1, ['web_search']), member('b', 'B', 1, ['web_search'])] };
    const { complete, seen } = teamModel((who, turn) => {
      if (who === 'lead') return turn === 0 ? calls(['use_skill', { name: 'team' }]) : turn === 1 ? calls(['run_team', roster]) : calls(['web_search', { query: 'more' }]);
      return calls(['web_search', { query: 'again' }]);
    });
    const hub = new AgentHub(complete, TOOLS);
    hub.start('plan a big launch');
    await until(() => hub.getJob(1)?.status !== 'running');
    expect(seen).toHaveLength(CALLS_PER_TASK);
    expect(seen.filter((s) => s.who !== 'lead')).toHaveLength(12);
    expect(hub.getJob(1)).toMatchObject({ status: 'failed', result: 'Stopped: it used every step one task may take.' });
  });

  it('a member’s research adds its sources and its stages to the job, and does not end the job', async () => {
    const readPage = fake('read_page', 'read', async () => ({ summary: 'Read nasa.gov', data: {}, sources: [{ title: 'NASA', url: 'https://nasa.gov/a' }] }));
    const research = fake('research', 'search', async (_args, ctx) => {
      ctx.progress?.('Searching “gaming niches”', 'search');
      return { summary: 'Researched 2 sources', data: { answer: 'Cozy games are under-served [1][2].' }, sources: [{ title: 'Tubefilter', url: 'https://tubefilter.com/x' }, { title: 'NASA', url: 'https://nasa.gov/a' }], final: 'Cozy games are under-served [1][2].' };
    });
    const roster = { intent: 'A channel plan.', topology: 'T1', members: [member('niche-researcher', 'Niche researcher', 1, ['research'])] };
    const { complete, of } = teamModel((who, turn) => {
      if (who === 'lead') return [calls(['read_page', { url: 'https://nasa.gov/a' }]), calls(['use_skill', { name: 'team' }]), calls(['run_team', roster]), says('Your plan is on the Desktop.')][turn];
      return turn === 0 ? calls(['research', { question: 'gaming niches' }]) : says('I-PASS: niche-researcher\n2. FINDINGS: cozy games');
    });
    const hub = new AgentHub(complete, [...TOOLS, readPage, research]);
    hub.start('plan my gaming channel');
    await until(() => hub.getJob(1)?.status !== 'running');

    expect(lastTool(of('niche-researcher')[1].messages)).toContain('Cozy games are under-served');
    const job = hub.getJob(1)!;
    expect(job).toMatchObject({ status: 'done', result: 'Your plan is on the Desktop.' });
    expect(job.sources.map((s) => s.url)).toEqual(['https://nasa.gov/a', 'https://tubefilter.com/x']);
    expect(job.steps.map((s) => s.label)).toEqual(['Read nasa.gov', 'Worked out how to go about it', 'Heard back from Niche researcher', 'Niche researcher · Researched 2 sources', 'Niche researcher · Searching “gaming niches”']);
  });

  it('in T4 members cannot see their own wave, and the lead gets the answers back as anonymous candidates', async () => {
    const roster = { intent: 'Pick a framework.', topology: 'T4', members: [member('react-advocate', 'React lens', 1, []), member('neutral-solver', 'Neutral lens', 1, [])] };
    const { complete, of } = teamModel(async (who, turn) => {
      if (who === 'lead') return [calls(['use_skill', { name: 'team' }]), calls(['run_team', roster]), says('Use Svelte.')][turn];
      if (who === 'react-advocate' && turn === 0) return calls(['post_to_team', { text: 'I pick React.' }]);
      if (who === 'neutral-solver' && turn === 0) {
        await until(() => of('react-advocate').length === 2);
        return calls(['read_team_board', {}]);
      }
      return says(`I-PASS: ${who}\n2. FINDINGS: my pick`);
    });
    const hub = new AgentHub(complete, TOOLS);
    hub.start('which web framework should my startup use');
    await until(() => hub.getJob(1)?.status !== 'running');

    expect(JSON.parse(lastTool(of('neutral-solver')[1].messages)).result).toEqual({ posts: [], packets: [] });
    const result = JSON.parse(lastTool(of('lead')[2].messages)).result;
    expect(result.packets.map((p: { member: string }) => p.member)).toEqual(['Candidate A', 'Candidate B']);
    expect(result.posts).toEqual(['Candidate A: I pick React.']);
    expect(hub.getJob(1)!.steps[1].label).toBe('Heard back from 2 candidates');
  });
});

describe('Gemini and tool calls it did not make', () => {
  it('gives every earlier tool call a thought signature for Gemini, and keeps a real one as it is', async () => {
    const { signedForGemini } = await import('../../src/lib/agents/agent-model.ts');
    const messages: AgentMessage[] = [
      { role: 'system', content: 'brief' },
      { role: 'assistant', content: null, tool_calls: [{ id: 'board-0', type: 'function', function: { name: 'read_team_board', arguments: '{}' } }] },
      { role: 'tool', tool_call_id: 'board-0', content: '{}' },
      { role: 'assistant', content: null, tool_calls: [{ id: 'g1', type: 'function', function: { name: 'write_file', arguments: '{}' }, extra_content: { google: { thought_signature: 'real' } } } as never] },
    ];
    const signed = signedForGemini(messages);
    const sig = (m: AgentMessage) => (m as { tool_calls?: { extra_content?: { google?: { thought_signature?: string } } }[] }).tool_calls?.[0]?.extra_content?.google?.thought_signature;
    expect(sig(signed[1])).toBe('skip_thought_signature_validator');
    expect(sig(signed[3])).toBe('real');
    expect(signed[0]).toBe(messages[0]);
    expect(sig(messages[1])).toBeUndefined(); // the job's own conversation is left as it was
  });
});
