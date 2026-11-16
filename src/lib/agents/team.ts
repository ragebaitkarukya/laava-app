/**
 * Teams of sub-agents inside one job. The team skill (skills/team.ts) tells the lead, the job's own agent, when
 * and how to plan one; this is the engine that runs it.
 *
 * The lead calls run_team with a roster. Each member is its own model loop on the same models as the lead, and it
 * starts blank: its brief, the team's roster and the team board, nothing of the conversation. Waves run in order
 * and the members of a wave side by side. Members read the board and post to it, and a member's last reply is its
 * I-PASS packet. Every packet and post goes back to the lead, who merges them and writes the result. Members'
 * steps go on the lead job's trail, each with the member's title in front; nothing else shows the team.
 *
 * The engine keeps the rules that matter most and that a model may not keep by itself: at most three members in a job; one
 * writer per wave (the others are made read-only); verifiers read-only and blind to the others' work; members can
 * never plan a team, load a skill or ask the user; and a turn budget, because the server allows a task only so
 * many model calls in all.
 */

import type { AgentMessage, CompleteTurn, ModelTurn } from './agent-model';
import { requireString, type AgentTool, type ToolContext, type ToolOutcome } from './tools';

/** Tools only the lead has: a member never plans a team, loads a skill, splits the job or asks the user. */
export const LEAD_ONLY: ReadonlySet<string> = new Set(['run_team', 'use_skill', 'split_into_jobs', 'ask_user']);
/** Kinds of work that only look; a tool of any other kind changes something. */
const LOOKING: ReadonlySet<string> = new Set(['look', 'search', 'read']);

/** Members a job hires in all, any later verifier included (owner, 2026-11-16: "maximum only three", so the free models are not exhausted). */
export const MAX_MEMBERS = 3;
const MAX_WAVES = 3;
/** Model turns all the members of a job's teams get together. The rest of what the server allows a task is the lead's. */
export const TEAM_TURNS = 20;
export const MIN_MEMBER_TURNS = 2;
export const MAX_MEMBER_TURNS = 8;
/** Members of a wave working at the same moment: more trips the free models' limits on tokens a minute. */
const WIDTH = 2;
/** A packet longer than this is cut (the research asks for about 1,200 tokens; an inline deliverable makes some longer). */
const PACKET_CHARS = 6000;
const POST_CHARS = 600;
const FIELD_CHARS = 1500;

export type Topology = 'T1' | 'T2' | 'T3' | 'T4';
const TOPOLOGY: Record<Topology, string> = {
  T1: 'parallel fan-out: members work side by side on separate parts, and the lead merges them',
  T2: 'staged contract pipeline: earlier waves settle the shared choices, later waves build on them',
  T3: 'single writer: members advise, read-only, and the lead writes the whole result',
  T4: 'blind ensemble: members answer the same question through different lenses without seeing each other',
};

export interface Member {
  id: string;
  /** What the user sees in front of the member's steps ("Designer"). */
  title: string;
  mission: string;
  stance: string;
  frameworks: string[];
  tradeOff: string;
  /** How it works and speaks, suited to this user. */
  character: string;
  scopeIn: string;
  scopeOut: string;
  inputs: string;
  deliverable: string;
  qualityBar: string[];
  /** Names of the tools it may use, after the engine's rules. */
  tools: string[];
  /** 1, 2 or 3, counted from the first wave there is. */
  wave: number;
  verifier: boolean;
  /** Why its tools were cut back to looking and reading, if they were. */
  limited: string | null;
}

export interface TeamPlan {
  intent: string;
  assumptions: string[];
  topology: Topology;
  members: Member[];
  waves: number;
  /** What the engine changed in the lead's roster, and why: told to the lead with the packets. */
  notes: string[];
}

/** Whether a tool changes things: anything but looking, searching and reading (a tool whose kind depends on its arguments counts as changing). */
export function changesThings(tool: AgentTool): boolean {
  return typeof tool.kind === 'function' || !LOOKING.has(tool.kind);
}

/** An id, title or stance that marks a member as a checker. */
const VERIFIER = /verif|audit|skeptic|critic(?!al)|\breview(?:er|ing)?\b|\btest(?:er|ing)?\b|\bqa\b|\bcheck(?:er|ing)?\b/i;

const str = (v: unknown, max = FIELD_CHARS): string => (typeof v === 'string' ? v.trim().slice(0, max) : typeof v === 'number' ? String(v) : '');
const strs = (v: unknown, max = 300): string[] => (Array.isArray(v) ? v : typeof v === 'string' ? v.split(/\n|;\s*/) : []).map((x) => str(x, max)).filter(Boolean).slice(0, 8);
const kebab = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);
const clip = (s: string, max: number): string => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s);
const record = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/**
 * The lead's roster, checked and made safe: throws a message the lead can act on when it cannot run as given;
 * otherwise cuts what breaks the rules and says so in `notes`.
 */
export function planTeam(args: Record<string, unknown>, available: readonly AgentTool[]): TeamPlan {
  const raw = Array.isArray(args.members) ? args.members.map(record).filter((m) => Object.keys(m).length) : [];
  if (!raw.length) throw new Error('Give run_team at least one member in "members".');
  if (raw.length > MAX_MEMBERS) throw new Error(`A team has at most ${MAX_MEMBERS} members; you gave ${raw.length}. Merge the members that share a context, or drop the thinnest.`);
  const topology = (['T1', 'T2', 'T3', 'T4'] as const).find((t) => str(args.topology).toUpperCase().startsWith(t)) ?? 'T1';
  const pool = available.filter((t) => !LEAD_ONLY.has(t.name));
  const notes: string[] = [];
  const ids = new Set<string>();

  const members: Member[] = raw.map((m, i) => {
    const persona = record(m.persona);
    const title = str(m.title, 40) || str(m.id, 40) || `Member ${i + 1}`;
    const id = kebab(str(m.id, 80) || title) || `member-${i + 1}`;
    if (ids.has(id)) throw new Error(`Two members have the id "${id}": give each its own.`);
    ids.add(id);
    const mission = str(m.mission);
    if (!mission) throw new Error(`Member "${id}" has no mission: give it one sentence naming what it must deliver.`);
    const wanted = [...new Set(strs(m.tools, 60))];
    const unknown = wanted.filter((name) => !pool.some((t) => t.name === name));
    if (unknown.length) notes.push(`${id}: left out ${unknown.join(', ')}, which a member cannot have.`);
    const wave = Math.round(Number(m.wave));
    const stance = str(persona.stance ?? m.stance, 200);
    return {
      id,
      title,
      mission,
      stance,
      frameworks: strs(persona.frameworks ?? m.frameworks, 120),
      tradeOff: str(persona.trade_off ?? m.trade_off, 300),
      character: str(typeof m.persona === 'string' ? m.persona : (persona.character ?? m.character), 300),
      scopeIn: str(m.scope_in),
      scopeOut: str(m.scope_out),
      inputs: str(m.inputs),
      deliverable: str(m.deliverable),
      qualityBar: strs(m.quality_bar),
      tools: wanted.filter((name) => !unknown.includes(name)),
      wave: Number.isFinite(wave) && wave >= 1 ? wave : 1,
      verifier: VERIFIER.test(`${id} ${title} ${stance}`),
      limited: null,
    };
  });

  // Waves counted from 1 with no gaps, and never more than three: anything later joins the third.
  const order = [...new Set(members.map((m) => m.wave))].sort((a, b) => a - b);
  if (order.length > MAX_WAVES) notes.push(`There are at most ${MAX_WAVES} waves: waves after the third run with it.`);
  for (const m of members) m.wave = Math.min(order.indexOf(m.wave) + 1, MAX_WAVES);
  const waves = Math.min(order.length, MAX_WAVES);

  const changing = (name: string) => {
    const tool = pool.find((t) => t.name === name);
    return !!tool && changesThings(tool);
  };
  const readOnly = (m: Member, why: string) => {
    const cut = m.tools.filter(changing);
    if (!cut.length) return;
    m.tools = m.tools.filter((name) => !cut.includes(name));
    m.limited = why;
    notes.push(`${m.id}: made read-only (${why}); it cannot use ${cut.join(', ')}.`);
  };
  for (const m of members) if (m.verifier) readOnly(m, 'a verifier only looks and reports');
  if (topology === 'T3' || topology === 'T4') {
    for (const m of members) readOnly(m, topology === 'T3' ? 'in T3 the lead is the only writer' : 'in T4 members only answer');
  } else {
    // One writer per wave: the first member listed with tools that change things keeps them.
    for (let wave = 1; wave <= waves; wave++) {
      const writers = members.filter((m) => m.wave === wave && m.tools.some(changing));
      for (const m of writers.slice(1)) readOnly(m, `${writers[0].title} (${writers[0].id}) is the one writer in wave ${wave}; post what you would write to it`);
    }
  }

  return { intent: str(args.intent, 3000), assumptions: strs(args.assumptions), topology, members, waves, notes };
}

/**
 * Turns each member gets: what is left split evenly, between 2 and 8 each. A team with no verifier leaves one
 * share unspent, for the verifier the lead should run after it merges.
 */
export function memberTurns(left: number, members: number, hasVerifier: boolean): number {
  if (left < MIN_MEMBER_TURNS * members) {
    throw new Error(
      left < MIN_MEMBER_TURNS
        ? "The team's turns for this task are used up: finish it yourself with what the members gave you."
        : `Only ${left} member turns are left for this task: run at most ${Math.floor(left / MIN_MEMBER_TURNS)} members, or finish it yourself.`
    );
  }
  return Math.max(MIN_MEMBER_TURNS, Math.min(MAX_MEMBER_TURNS, Math.floor(left / (members + (hasVerifier ? 0 : 1)))));
}

export interface Post {
  /** Which of the job's teams it came from (1, 2...). */
  team: number;
  from: string;
  title: string;
  wave: number;
  to: string;
  text: string;
}

export interface Packet {
  team: number;
  id: string;
  title: string;
  wave: number;
  /** "reported": the member wrote its packet; otherwise AskLaava wrote one for it, saying it is unfinished. */
  status: 'reported' | 'out of turns' | 'failed';
  turns: number;
  text: string;
}

/** What a job's teams have said. Kept for the whole job, so a later team (a verifier, a retry) can build on an earlier one. */
export class TeamBoard {
  readonly posts: Post[] = [];
  readonly packets: Packet[] = [];
  /** Teams run so far in this job. */
  teams = 0;
  /** Member model turns taken so far in this job. */
  turns = 0;
  /** Members hired so far in this job, in all its teams. */
  hired = 0;
}

/** What one member sees on the board. A verifier sees nobody's work (it checks with a clean context); in T4 nobody sees their own wave's. */
export function boardView(board: TeamBoard, member: Member, team: number, topology: Topology): { note?: string; posts: string[]; packets: { from: string; wave: number; status: string; packet: string }[] } {
  if (member.verifier) return { note: "You check with a clean context: you do not see the other members' work, only what your brief gives you.", posts: [], packets: [] };
  const blind = (entry: { team: number; wave: number }) => topology === 'T4' && entry.team === team && entry.wave === member.wave;
  return {
    posts: board.posts.filter((p) => p.from !== member.id && !blind(p)).map((p) => `${p.title} (${p.from}) to ${p.to}: ${p.text}`),
    packets: board.packets.filter((p) => !(p.team === team && p.id === member.id) && !blind(p)).map((p) => ({ from: `${p.title} (${p.id})`, wave: p.wave, status: p.status, packet: p.text })),
  };
}

export type StepResult = { result: unknown; summary?: string } | { error: string };

export interface TeamDeps {
  complete: CompleteTurn;
  /** The job's tools; members are given some of them (never the lead's own, LEAD_ONLY). */
  tools: () => readonly AgentTool[];
  /** The job's board. */
  board: (jobId: number) => TeamBoard;
  /** Model calls the job can still spend on members, from what the server allows a task (less what the lead used and keeps). */
  callsLeft: (jobId: number) => number;
  /** One member model call made. */
  spend: (jobId: number) => void;
  /** Runs a member's tool call as a step on the job's trail, its label starting with the member's title. Never throws. */
  runStep: (jobId: number, title: string, tools: readonly AgentTool[], call: { name: string; args: Record<string, unknown> }, signal: AbortSignal) => Promise<StepResult>;
}

const LAST_TURN = 'This is your last turn. Reply now with your I-PASS packet, with no tool calls.';

const MEMBER_RULES = [
  "- Stay inside what you own, and do it fully. If you find something that changes another member's work, post it to the team and put it under ALERTS.",
  '- The team board (read_team_board) has what the others posted and the packets of the members who have finished. Use post_to_team only for a decision or finding the others must use now (a name, a colour, a path, a number), in a line or two.',
  '- Never ask the user anything: nobody will answer. If something you need is missing, choose a sensible default and mark it [ASSUMPTION], or mark it [BLOCKER] and do the rest. Never guess silently.',
  '- Use only facts a tool gave you for paths, addresses, titles, names and numbers; never invent a source. Paths start with a known folder: Desktop, Documents, Downloads, Pictures, Music, Videos or Home (for example Desktop/Site/index.html).',
  '- Change only what you own, never a file another member owns, and delete nothing.',
  '- If a tool fails, do not repeat the same call: try one other way, or report the blocker.',
];

const VERIFIER_RULES = [
  '- You are the clean-context verifier: check the work, never rewrite it. Premortem: assume it is six months from now and this deliverable failed badly; work back from the artifact itself to why. Check that every requirement is met, that it agrees with itself and its sums add up, spot-check its facts with your tools, and test what can be tested.',
  '- In section 3 give VERDICT: PASS, PASS_WITH_MINOR_NITS or FAIL_REQUIRES_REVISION, then one line per finding: ID | CRITICAL_BLOCKER, MAJOR_ISSUE or MINOR_NIT | where (file:line or section) | the evidence | the exact fix for the lead.',
];

const ipass = (id: string) =>
  [
    `I-PASS: ${id}`,
    '1. STATUS: COMPLETED, PARTIAL_BLOCKED or TOO_HARD_ESCALATION. CONFIDENCE: HIGH, MEDIUM or LOW, and one sentence on what is checked and what is estimated.',
    '2. FINDINGS: 3 to 7 short bullets with the decisions and numbers. UNIQUE: 1 to 3 things the others will not know and the lead must not drop.',
    '3. DELIVERABLE: the paths you wrote, or the full output itself. EVIDENCE: each key claim <- where it came from (a path, an address, a tool result).',
    "4. ASSUMPTIONS: every choice nobody told you (names, units, numbers, styles, libraries). RISKS: if X happens, do Y. ALERTS: anything that changes another member's work.",
    '5. CHECK: each quality-bar item, PASS or FAIL. MERGE: one or two sentences on how the lead should fit this in.',
  ].join('\n');

const bullets = (items: readonly string[]) => items.map((item) => `- ${item}`).join('\n');

/** A member's whole world: the twelve parts of a role brief, the roster, the rules and the packet it must end with. */
export function memberBrief(m: Member, plan: TeamPlan, request: string, turns: number): string {
  const roster = plan.members.map((o) => {
    const how = [o.stance, o.frameworks.join(', ')].filter(Boolean).join('; ');
    return `- ${o.id === m.id ? 'YOU, ' : ''}${o.title} (${o.id}), wave ${o.wave}${o.verifier ? ', verifier' : ''}: ${o.mission}${o.scopeIn ? ` Owns: ${o.scopeIn}` : ''}${how ? ` (${how})` : ''}`;
  });
  const lines: (string | null)[] = [
    `You are the ${m.title} (${m.id}) on a small AskLaava team doing one task for the user on their Windows PC. You start with no memory of the conversation: this brief is all you know, and nobody watches you work. The team's lead reads your final reply.`,
    '',
    `THE USER ASKED: ${request}`,
    `COMMANDER'S INTENT: ${plan.intent || request}`,
    plan.assumptions.length ? `SHARED ASSUMPTIONS (treat them as facts):\n${bullets(plan.assumptions)}` : null,
    `YOUR MISSION: ${m.mission}`,
    `WAVE: ${m.wave} of ${plan.waves}. Topology ${plan.topology}, ${TOPOLOGY[plan.topology]}.`,
    m.frameworks.length ? `SPECIALTY: apply ${m.frameworks.join(', ')}, rigorously.` : null,
    m.stance || m.tradeOff ? `STANCE: ${m.stance || 'your own'}.${m.tradeOff ? ` TRADE-OFF: ${m.tradeOff} When you make that trade, say so in your packet.` : ''}` : null,
    m.character ? `CHARACTER: ${m.character}` : null,
    `YOU OWN: ${m.scopeIn || m.mission}`,
    m.scopeOut ? `NOT YOURS (do not research, draft or change it): ${m.scopeOut}` : null,
    m.inputs ? `INPUTS: ${m.inputs}` : null,
    `DELIVERABLE: ${m.deliverable || 'the result of your mission, in section 3 of your packet'}`,
    m.qualityBar.length ? `QUALITY BAR (each must pass):\n${bullets(m.qualityBar)}` : null,
    `TOOLS: ${m.tools.length ? m.tools.join(', ') : 'none of the computer tools'}, plus read_team_board and post_to_team.${m.limited ? ` Your tools were cut to looking and reading: ${m.limited}. Put what you would have written in your packet.` : ''}`,
    `BUDGET: ${turns} turns at most; each reply you give is one turn, with or without tool calls. Stop as soon as the quality bar passes, and do not over-search.`,
    '',
    'THE TEAM:',
    ...roster,
    '- lead: planned the team, merges every packet, writes the final result, and is the only one who speaks to the user.',
    '',
    'RULES:',
    ...MEMBER_RULES,
    ...(m.verifier ? VERIFIER_RULES : []),
    '',
    'YOUR LAST REPLY, with no tool call, is your handoff packet, in exactly this form (under 900 words, apart from an inline deliverable):',
    ipass(m.id),
  ];
  return lines.filter((line): line is string => line !== null).join('\n');
}

/** The board's two tools, for one member. */
function boardTools(board: TeamBoard, m: Member, team: number, plan: TeamPlan): AgentTool[] {
  const read: AgentTool = {
    name: 'read_team_board',
    app: 'AskLaava',
    kind: 'read',
    description: "Shows what the other members posted and the packets of the members who have finished (earlier waves' work is here). Read it before you build on another member's work.",
    parameters: { type: 'object', properties: {}, required: [] },
    describe: () => 'Reading the team board',
    async run() {
      return { summary: 'Read the team board', data: boardView(board, m, team, plan.topology) };
    },
  };
  const ids = plan.members.map((o) => o.id);
  const post: AgentTool<{ text?: unknown; to?: unknown }> = {
    name: 'post_to_team',
    app: 'AskLaava',
    kind: 'mail',
    description: 'Posts a short note on the team board, for a decision or finding the others must use now (a name, a colour, a path, a number, a risk). One or two lines; not for chatting, and not your packet.',
    parameters: {
      type: 'object',
      properties: { text: { type: 'string', description: 'The note' }, to: { type: 'string', description: `Who it is for: ${[...ids.filter((id) => id !== m.id), 'lead'].join(', ')}, or all (the default)` } },
      required: ['text'],
    },
    describe: () => 'Telling the team',
    async run(args) {
      const text = requireString(args as Record<string, unknown>, 'text').slice(0, POST_CHARS);
      const to = typeof args.to === 'string' && (ids.includes(args.to) || args.to === 'lead') ? args.to : 'all';
      board.posts.push({ team, from: m.id, title: m.title, wave: m.wave, to, text });
      return { summary: `Told ${to === 'all' ? 'the team' : to === 'lead' ? 'the lead' : plan.members.find((o) => o.id === to)?.title ?? to}: ${clip(text, 70)}`, data: { posted: true } };
    },
  };
  return [read, post];
}

/** The packet AskLaava writes for a member that did not write its own. */
function unfinished(m: Member, why: string, did: readonly string[], said: string): string {
  return [
    `I-PASS: ${m.id} (written by AskLaava: the member did not finish its packet)`,
    `1. STATUS: PARTIAL_BLOCKED. CONFIDENCE: LOW, because ${why}.`,
    `2. FINDINGS: ${said ? clip(said, 1500) : 'none written yet.'}`,
    `3. DELIVERABLE: not finished. Steps it got through: ${did.length ? did.join('; ') : 'none'}.`,
    '4. ASSUMPTIONS: not reported. RISKS: its part may be missing or half done. ALERTS: none reported.',
    '5. CHECK: not checked. MERGE: look at what it left, then finish its part yourself or run it again with a narrower brief.',
  ].join('\n');
}

interface MemberRun {
  jobId: number;
  plan: TeamPlan;
  team: number;
  turns: number;
  request: string;
  board: TeamBoard;
  signal: AbortSignal;
  deps: TeamDeps;
}

/** One member, start to packet: its own model loop, its own tools, at most `turns` model calls. */
async function runMember(m: Member, run: MemberRun): Promise<Packet> {
  const { deps, signal, jobId, board } = run;
  const tools = [...deps.tools().filter((t) => !LEAD_ONLY.has(t.name) && m.tools.includes(t.name)), ...boardTools(board, m, run.team, run.plan)];
  const packet = (status: Packet['status'], turns: number, text: string): Packet => ({ team: run.team, id: m.id, title: m.title, wave: m.wave, status, turns, text: clip(text, PACKET_CHARS) });
  const messages: AgentMessage[] = [
    { role: 'system', content: memberBrief(m, run.plan, run.request, run.turns) },
    { role: 'user', content: `Start now. Your mission: ${m.mission}` },
    // A member's first look is at the board. It is also why the server counts a member's turns as steps of the
    // user's task: it takes a conversation in which no tool has answered yet as a new task, one of the user's few.
    { role: 'assistant', content: null, tool_calls: [{ id: 'board-0', type: 'function', function: { name: 'read_team_board', arguments: '{}' } }] },
    { role: 'tool', tool_call_id: 'board-0', content: JSON.stringify({ result: boardView(board, m, run.team, run.plan.topology) }) },
  ];
  const did: string[] = [];
  let said = '';
  for (let n = 0; n < run.turns; n++) {
    if (signal.aborted) throw new Error('Stopped.');
    const last = n === run.turns - 1;
    if (last && n > 0) messages.push({ role: 'user', content: LAST_TURN });
    board.turns++;
    deps.spend(jobId);
    let turn: ModelTurn;
    try {
      turn = await deps.complete(messages, tools, signal);
    } catch (err) {
      // Stopped, or the plan is used up: that ends the whole job, not just this member.
      if (signal.aborted || (err as { plan?: boolean }).plan) throw err;
      return packet('failed', n + 1, unfinished(m, `the model service did not answer (${(err as Error).message})`, did, said));
    }
    if (!turn.calls.length) return turn.text ? packet('reported', n + 1, turn.text) : packet('failed', n + 1, unfinished(m, 'its last reply was empty', did, said));
    if (turn.text) said = turn.text;
    // Out of turns: what it asked for now is not run, as there would be no turn left to read the result.
    if (last) break;
    messages.push(turn.message);
    for (const call of turn.calls) {
      const outcome = await deps.runStep(jobId, m.title, tools, call, signal);
      if (signal.aborted) throw new Error('Stopped.');
      did.push('error' in outcome ? `failed: ${call.name} (${clip(outcome.error, 120)})` : (outcome.summary ?? call.name));
      messages.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify('error' in outcome ? { error: outcome.error } : { result: outcome.result }) });
    }
  }
  return packet('out of turns', run.turns, unfinished(m, `it ran out of its ${run.turns} turns before it finished`, did, said));
}

/** Runs `work` on every item, `width` at a time. */
async function inParallel<T>(items: readonly T[], width: number, work: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < items.length) await work(items[next++]);
  };
  await Promise.all(Array.from({ length: Math.min(width, items.length) }, worker));
}

const NEXT =
  'Now merge as editor-in-chief (team skill, step 6): triage every status, place every UNIQUE finding, give every clashing assumption one canonical value, then write the result yourself in one voice. Then verify (step 7).';

async function runTeam(args: Record<string, unknown>, ctx: ToolContext, deps: TeamDeps): Promise<ToolOutcome> {
  const jobId = ctx.jobId ?? 0;
  const plan = planTeam(args, deps.tools());
  const board = deps.board(jobId);
  const room = MAX_MEMBERS - board.hired;
  if (plan.members.length > room)
    throw new Error(
      room > 0
        ? `A job hires at most ${MAX_MEMBERS} members in all, and ${board.hired} already worked on this one: give run_team ${room} at most, or do the rest yourself.`
        : `This job has had its ${MAX_MEMBERS} members already: do the rest yourself.`
    );
  board.hired += plan.members.length;
  const left = () => Math.max(0, Math.min(TEAM_TURNS - board.turns, deps.callsLeft(jobId)));
  const turns = memberTurns(left(), plan.members.length, plan.members.some((m) => m.verifier));
  const team = ++board.teams;
  const before = board.turns;
  const run: MemberRun = { jobId, plan, team, turns, request: ctx.request ?? '', board, signal: ctx.signal, deps };
  for (let wave = 1; wave <= plan.waves; wave++) {
    await inParallel(
      plan.members.filter((m) => m.wave === wave),
      WIDTH,
      async (m) => {
        board.packets.push(await runMember(m, run));
      }
    );
  }

  // In T4 the lead judges the answers blind: Candidate A, B, C, in roster order.
  const blind = plan.topology === 'T4';
  const name = (id: string, title: string) => (blind ? `Candidate ${String.fromCharCode(65 + plan.members.findIndex((m) => m.id === id))}` : `${title} (${id})`);
  const packets = plan.members.map((m) => board.packets.find((p) => p.team === team && p.id === m.id)).filter((p): p is Packet => !!p);
  const posts = board.posts.filter((p) => p.team === team).map((p) => `${name(p.from, p.title)}${blind ? '' : ` to ${p.to}`}: ${p.text}`);
  const unfinishedCount = packets.filter((p) => p.status !== 'reported').length;
  const titles = blind ? `${packets.length} candidates` : packets.map((p) => p.title).join(', ');
  return {
    summary: `Heard back from ${titles}${unfinishedCount ? ` (${unfinishedCount} did not finish)` : ''}`,
    data: {
      topology: plan.topology,
      turns: { each: turns, used: board.turns - before, left_for_members: left() },
      notes: plan.notes,
      packets: packets.map((p) => ({ member: name(p.id, p.title), wave: p.wave, status: p.status, packet: p.text })),
      posts,
      next: NEXT,
    },
  };
}

const TEAM_PARAMETERS: AgentTool['parameters'] = {
  type: 'object',
  properties: {
    intent: {
      type: 'string',
      description: "Commander's intent, shared by every member: the user's goal and who it is for, the deliverable, the hard limits, and every locked shared choice (paths, file names, ids, palette, the niche)",
    },
    assumptions: { type: 'array', items: { type: 'string' }, description: 'The working assumptions every member shares: the defaults you chose' },
    topology: { type: 'string', enum: ['T1', 'T2', 'T3', 'T4'], description: 'T1 parallel fan-out, T2 staged contract pipeline, T3 single writer (you) with read-only advisors, T4 blind ensemble' },
    members: {
      type: 'array',
      description: '1 to 3 members (3 in all for the whole job)',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'kebab-case, e.g. brand-copy-strategist' },
          title: { type: 'string', description: 'Short job title the user sees on its steps, e.g. Copywriter' },
          mission: { type: 'string', description: 'One imperative sentence naming the checkable deliverable' },
          persona: {
            type: 'object',
            properties: {
              stance: { type: 'string', description: 'Divergent Explorer, Convergent Builder, Pragmatic Optimizer or Zero-Context Skeptical Critic' },
              frameworks: { type: 'array', items: { type: 'string' }, description: '2 to 4 named frameworks it applies' },
              trade_off: { type: 'string', description: 'When A conflicts with B, it chooses A' },
              character: { type: 'string', description: 'How it works and speaks, suited to this user; under 25 words, no names or backstory' },
            },
            required: ['stance', 'frameworks', 'trade_off', 'character'],
          },
          scope_in: { type: 'string', description: 'What it owns, with its share of any budget' },
          scope_out: { type: 'string', description: 'What it must not touch, and which member owns it' },
          inputs: { type: 'string', description: 'Exact paths, addresses and locked choices it starts from' },
          deliverable: { type: 'string', description: 'The exact file paths it writes, or the inline format of its output' },
          quality_bar: { type: 'array', items: { type: 'string' }, description: '3 to 5 checks that clearly pass or fail' },
          tools: { type: 'array', items: { type: 'string' }, description: 'Names of the tools it may use: only what it needs' },
          wave: { type: 'integer', description: '1, 2 or 3' },
        },
        required: ['id', 'title', 'mission', 'persona', 'scope_in', 'scope_out', 'deliverable', 'quality_bar', 'tools', 'wave'],
      },
    },
  },
  required: ['intent', 'topology', 'members'],
};

/** Titles from the lead's roster as given, for the step's line while the team works. */
function titlesOf(args: Record<string, unknown>): string[] {
  return (Array.isArray(args.members) ? args.members : []).map((m) => str(record(m).title, 40) || str(record(m).id, 40)).filter(Boolean).slice(0, MAX_MEMBERS);
}

/** The lead's tool for running a team. Offered to the lead only, and only once it has loaded the team skill. */
export function teamTool(deps: TeamDeps): AgentTool<Record<string, unknown>> {
  return {
    name: 'run_team',
    app: 'AskLaava',
    kind: 'app',
    description:
      'Runs a team of sub-agents on this task, as the team skill says (load it first with use_skill). Each member starts blank with only its brief, works with its own tools in its wave (wave 1 first; the members of a wave at the same time), can read and post to the team board, and ends with an I-PASS packet. You get every packet and post back, then merge them and write the result. At most 3 members in all for the job; one member per wave keeps tools that change things (the others are made read-only); verifiers are read-only; all members together get 20 turns per task.',
    parameters: TEAM_PARAMETERS,
    describe: (args) => {
      const titles = titlesOf(args);
      return titles.length ? `Working with a team: ${titles.join(', ')}` : 'Putting a team together';
    },
    run: (args, ctx) => runTeam(args, ctx, deps),
  };
}
