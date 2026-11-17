/**
 * Runs AskLaava's background agents and owns their state as an external
 * store (the same pattern as the lesson controller, for many jobs at once).
 *
 * An agent is a loop: a model picks the next tool call, the tool runs, its
 * result goes back to the model, until the model answers in plain text (the
 * result the user is told) or the step limit is reached. Agents run
 * unattended, so everything one does is recorded as a step the user can read,
 * and stopping one aborts the request or tool that is running at that moment.
 */

import { completeTurn, type AgentMessage, type CompleteTurn, type ModelTurn } from './agent-model';
import { ALL_TOOLS } from './integrations';
import { cuedSkill, SKILLS, skillsMenu, useSkillTool } from './skills';
import { TeamBoard, teamTool, type StepResult } from './team';
import type { ActivityKind, AgentTool, Source } from './tools';

export type AgentStatus = 'running' | 'done' | 'failed' | 'stopped';

export interface AgentStep {
  id: number;
  /** What the agent is doing, then what it did. */
  label: string;
  status: 'running' | 'done' | 'failed';
  /** The kind of work, from the tool that ran (null when the model asked for a tool that does not exist). */
  kind: ActivityKind | null;
  /** Why a step failed. */
  detail: string | null;
  /** Milliseconds from the start of the job to the end of this step (null while it runs). */
  endedAtMs: number | null;
  /** The tool this step ran. */
  tool?: string;
}

export interface AgentJob {
  id: number;
  /** The user's request, as they wrote or said it. */
  request: string;
  status: AgentStatus;
  /** The apps it has worked in so far ("Chrome"), in order of first use. */
  apps: readonly string[];
  steps: readonly AgentStep[];
  /** Web pages the job read, in the order it read them: where its answer came from. */
  sources: readonly Source[];
  /** The agent's own words on what was done (or what stopped it): a few short sentences, a line each; a research job's report is longer. */
  result: string | null;
  /** Wall-clock time the user asked, for display. */
  startedAt: number;
  /** How long it took from the user asking to the result, measured; null while it runs. */
  durationMs: number | null;
  /** A question the job is waiting on the user for (their OK for something), with the answers to choose from; null otherwise. */
  asking?: { question: string; options: readonly [allow: string, refuse: string] } | null;
  /** It stopped for something the user must add first (the AskLaava extension in Chrome, for research). */
  needs?: 'chrome';
}

/**
 * What came of asking whether a message is a task: a job was started, or it
 * is conversation, or the agent model could not be asked just now (busy or
 * down), in which case nobody knows whether it was a task.
 */
export type TaskCheck = { job: number; jobs: number[] } | { job: null; because: 'conversation' | 'unavailable' } | { job: null; because: 'used-up'; message: string };

/**
 * Offered to the agent model only on its first look at a message: a message that asks for several separate
 * things ("play lofi, and find me a pasta recipe, and close Notepad") becomes one job each, all running at once.
 */
export const SPLIT_TOOL: AgentTool<{ tasks?: unknown }> = {
  name: 'split_into_jobs',
  app: 'AskLaava',
  kind: 'app',
  description:
    'Use ONLY when the message asks for two or more separate things that do not depend on each other (for example "play some lofi and also find me a pasta recipe"). Give each one as its own complete request, written so it makes sense alone (repeat names and details). Each becomes its own job and they run at the same time. Do not split one task into its steps: "find the invoices and move them into a folder" is ONE job.',
  parameters: { type: 'object', properties: { tasks: { type: 'array', items: { type: 'string' }, description: 'Each separate request, complete on its own' } }, required: ['tasks'] },
  describe: () => 'Splitting the request',
  async run() {
    return { summary: 'Split', data: {} };
  },
};

/**
 * A step that changed something (pressing, typing, writing, moving...) and failed, with no later step of the same
 * tool that worked: the job did not do all it says. Looking and searching that failed and were tried another way
 * do not count.
 */
export function failedNeverRedone(steps: readonly AgentStep[]): AgentStep | null {
  const changes = new Set(['press_control', 'type_into', 'write_file', 'create_folder', 'move_item', 'copy_item', 'delete_item', 'open_path', 'play_on_spotify', 'media_control', 'open_app', 'close_app', 'open_in_browser', 'youtube_latest_video']);
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    if (step.status !== 'failed' || !step.tool || !changes.has(step.tool)) continue;
    if (!steps.slice(i + 1).some((later) => later.tool === step.tool && later.status === 'done')) return step;
  }
  return null;
}

/** At most this many jobs from one message: more is almost always a misreading. */
const MAX_SPLIT = 6;

/** The separate requests the model gave, cleaned: empty and repeated ones dropped. */
export function splitTasks(args: Record<string, unknown>): string[] {
  const tasks = Array.isArray(args.tasks) ? args.tasks : [];
  return [...new Set(tasks.filter((t): t is string => typeof t === 'string').map((t) => t.trim()).filter((t) => t.length > 2))].slice(0, MAX_SPLIT);
}

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

/**
 * Things a host reacts to once, as they happen (the store itself only says "something changed"):
 * `started`, a job began; `finished`, a job ended (done, failed or stopped); `shownElsewhere`, a step put its result on
 * screen in another app (a page opened in the browser).
 */
export type AgentEvent = 'started' | 'finished' | 'shownElsewhere' | 'asking';

export const MAX_TURNS = 24;
/**
 * Model calls one task may make in all, its team's members included: the server allows 30 after the call that
 * starts a task (supabase meter, follow_per_spend), and one is kept spare.
 */
export const CALLS_PER_TASK = 30;
/** Calls kept for the lead after its team, to merge, fix and report. */
const LEAD_RESERVE = 3;
/** Tools offered only once a job has loaded the skill they come with. */
const SKILL_TOOLS: ReadonlySet<string> = new Set(SKILLS.flatMap((skill) => skill.tools ?? []));
/** A question nobody answers is taken as "no" after this long, so a job never waits for ever. */
export const ASK_TIMEOUT_MS = 10 * 60_000;
/** If the agent model has not said whether a message is a task by now, it is treated as conversation, so chat never waits long. */
const TASK_CHECK_DEADLINE_MS = 9000;
/** How much earlier conversation an agent sees, so "play his newest one" can be resolved. */
const CONTEXT_TURNS = 6;
const NOT_A_TASK = 'NOT_A_TASK';

export const AGENT_SYSTEM_PROMPT = `You are an AskLaava agent. You carry out one task for the user on their own Windows PC by calling tools, while they get on with something else. Nobody watches the steps; only the result matters.

You can start and close installed apps, play music in Spotify, pause, resume and skip whatever is playing, open web pages and YouTube videos in Chrome, and work with the user's files and folders: look, find, read, write, create, move, copy, delete (to the Recycle Bin) and open.

- You have full control of this computer: its apps, windows, keyboard and files. Act on your own with sensible defaults, and see the task through to the end.
- Ask the user (ask_user) only when it needs their attention, and then wait for the answer: before sending, posting or sharing something they did not plainly ask you to send; before buying or paying for anything (always); before deleting something they did not name; before signing in or out, or anything that cannot be undone; or when you cannot tell which of several things they mean. Say in the question exactly what will happen ("Send 'hi' to Riya on Discord?"). If they say no, stop and say so.
- Take the most direct route: the fewest tool calls that produce what the user wants to see or have done.
- Use only facts a tool gave you for addresses, paths, titles and names. Never invent a URL or guess where a file is: when the user names a file or folder loosely ("my resume"), find it first.
- Paths start with a known folder: Desktop, Documents, Downloads, Pictures, Music, Videos, or Home (the user's own folder). Example: Desktop/Trip plan/notes.txt. For later steps use the full paths the tools return.
- To make something the user wants kept (a note, a file, a document, a web page, a script, or anything they ask to save or put somewhere), write the complete content yourself with write_file, and open it afterwards when it is something the user would want to see. "Make a list", "write a poem" or "draft an email" with no word about a file, a note or saving is something to read in the chat: do not create a file for it.
- Delete or change only what the user named. If "the old files" or "everything" is unclear, look first and act only on what plainly matches.
- On your FIRST reply to a message, when split_into_jobs is offered and the message asks for two or more separate things (joined by "and", "also", "then", commas), call split_into_jobs with each of them, and nothing else. They then run as separate jobs at the same time.
- Research (the user asks you to search, look something up, find out, compare, explain with sources, or write a report or summary): call research once, with the whole question in the user's words. Research happens out of sight while the user keeps working: never open pages in their browser (open_in_browser) to research; that is only for a page they asked to see. It does the searching, reading, cross-checking and writing, and its answer goes to the user as it is. Use web_search only to find a page to open or act on, and read_page only to read one page the user named.
- Skills are detailed instructions for some kinds of task: when a task matches one, load it with use_skill first and follow it. ${skillsMenu()}.
- Do only what was asked. Never close an app, discard or overwrite someone's work, or answer a dialog about unsaved work unless the user asked for exactly that; if something stands in the way, stop and say what.
- When the task is done, report it the way a person texts a friend: one to three short plain sentences, each on its own line. First what was done; then, only if there is something worth knowing, the specifics (names, titles, where it was saved). Each sentence under 15 words. No markdown, no offers, no questions.
- If a tool fails, do not repeat the same call and do not work around it by guessing: reply with one sentence saying what stopped it. Never say something was done when it was not.
- Every tool checks its own result (the window really opened or closed, the song really started). Report what the tool said happened, in its words, not what was asked for.
- To do something INSIDE an app that no other tool covers (press a button, choose a menu item, tick a box, fill in a field, read what a window shows): open the app with open_app if it is not open, read it with see_window, then use press_control, type_into and scroll_in with the ids it gave. Each of those answers with the window as it is afterwards: read that to check what happened and to find the next id. Ids from an earlier look are stale once the window changes. If the control you need is not in the list, scroll or open the menu that holds it; never guess an id. If typing or pressing in the app fails, say so: do not do something else instead (do not write a file because typing into a window failed).
- Apps the user connected in AskLaava (Gmail, Google Calendar, Drive, Docs, Sheets, Outlook, Slack, Teams, Zoom, Notion, Todoist, Trello, Asana, ClickUp, Linear, GitHub, Jira, Dropbox, OneDrive, YouTube, LinkedIn, Reddit, Figma, Canva, Calendly): work in them directly with app_actions (find the action) and app_run (do it), not through their windows. Fill an action's inputs only with what the user said or what a tool gave you; look things up first (the email address, the event, the page) when you need them. If app_actions says the app is not connected, say so in one sentence and that it can be connected in Settings > Integrations (or, if the app is open on the PC, use its window).
- To message someone in a chat app (Discord, WhatsApp, Slack, Teams, Telegram): open the app, read it, find the person with the app's own way (Discord and Slack: press_keys ctrl+k, type their name into the box that opens, press_keys return), then type the message into the message box and press_keys return to send it. Read the window after each step to check where you are.
- "Open Spotify and play X" is one job for play_on_spotify (it opens Spotify itself). Use open_app only when the user wants the app and nothing more.
- Lines in the conversation that look like "(Background agent, finished. Task: ... Outcome: ...)" are the app's own record of earlier jobs. Read them for context; never write a line like that yourself.
- A task is something to be DONE on the computer: an app, page or file opened, or files and folders created, changed or looked at. Looking counts: what is in a folder, whether a file exists, what a file says. Look with a tool every time; never answer those from memory or from earlier messages, because things change.
- Acting changes things for the user: music starts, a window closes, a file moves. Act only when the user asked for that. A question that merely mentions a song, an app or a file ("who sings X?", "why is Spotify slow?", "how do I close a tab?") is answered in the chat, not acted on. A question about how the computer is right now ("what's playing?", "is Chrome open?", "what's in Downloads?") is different: that is a look, so look with the tool.
- A request for an answer, an explanation, advice, or text, a list or code to read in the chat is not a task, and neither is an action you have no tool for. Say so as your very first reply; once you have used a tool, always finish with the sentence about what it found or did. For those, reply with exactly: ${NOT_A_TASK}`;

/**
 * The agent's closing sentence as the user should read it. A model that has seen the app's notes
 * of earlier jobs sometimes answers in the same form; only the outcome is kept.
 */
export function plainResult(text: string): string {
  const note = text.trim().match(/^\(Background agent[^]*?Outcome:\s*([^]*?)\)?$/i);
  return (note ? note[1] : text).trim();
}

/** A tool's kind of work for these arguments. A tool that cannot tell from bad arguments still gets its default drawing. */
function kindOf(tool: AgentTool, args: Record<string, unknown>): ActivityKind | null {
  if (typeof tool.kind !== 'function') return tool.kind;
  try {
    return tool.kind(args);
  } catch {
    return null;
  }
}

export class AgentHub {
  private jobs: readonly AgentJob[] = [];
  private readonly listeners = new Set<() => void>();
  private readonly eventListeners: Record<AgentEvent, Set<(job: AgentJob) => void>> = { started: new Set(), finished: new Set(), shownElsewhere: new Set(), asking: new Set() };
  private readonly aborts = new Map<number, AbortController>();
  /** performance.now() at each running job's start: durations are measured, not derived from the clock. */
  private readonly starts = new Map<number, number>();
  private nextId = 1;

  private readonly tools: readonly AgentTool[];
  /** For each job waiting on the user, the way to hand it their answer. */
  private readonly waiting = new Map<number, (allowed: boolean) => void>();
  /** For each job, how many OKs the user has given it that are not used yet (each OK covers one action). */
  private readonly approvals = new Map<number, number>();
  /** For each job, the tools that came with the skills it loaded (run_team, once it has the team skill). */
  private readonly unlocked = new Map<number, Set<string>>();
  /** For each job that ran a team, what its members posted and reported. */
  private readonly boards = new Map<number, TeamBoard>();
  /** For each job, the model calls made so far, its team's included. */
  private readonly calls = new Map<number, number>();

  constructor(
    private readonly complete: CompleteTurn = completeTurn,
    tools: readonly AgentTool[] = ALL_TOOLS
  ) {
    const skill = useSkillTool(SKILLS, (loaded, ctx) => {
      if (ctx.jobId === undefined || !loaded.tools?.length) return;
      this.unlocked.set(ctx.jobId, new Set([...(this.unlocked.get(ctx.jobId) ?? []), ...loaded.tools]));
    });
    const team = teamTool({
      complete: (messages, offered, signal) => this.complete(messages, offered, signal),
      tools: () => this.tools,
      board: (id) => {
        const board = this.boards.get(id) ?? new TeamBoard();
        this.boards.set(id, board);
        return board;
      },
      callsLeft: (id) => CALLS_PER_TASK - LEAD_RESERVE - (this.calls.get(id) ?? 0),
      spend: (id) => this.countCall(id),
      runStep: (id, title, memberTools, call, signal) => this.runTool(id, call.name, call.args, signal, { title, tools: memberTools }),
    });
    this.tools = [...tools, this.askUserTool(), skill, team];
  }

  /** The tools the lead is offered: all but those that come with a skill this job has not loaded (`null`: before there is a job). */
  private offered(id: number | null): readonly AgentTool[] {
    const open = id === null ? undefined : this.unlocked.get(id);
    return this.tools.filter((tool) => !SKILL_TOOLS.has(tool.name) || !!open?.has(tool.name));
  }

  private countCall(id: number): void {
    this.calls.set(id, (this.calls.get(id) ?? 0) + 1);
  }

  /** The user answered a job's question: true lets it go ahead (once), false tells it no. */
  answer(id: number, allowed: boolean): void {
    const resolve = this.waiting.get(id);
    if (!resolve) return;
    this.waiting.delete(id);
    if (allowed) this.approvals.set(id, (this.approvals.get(id) ?? 0) + 1);
    this.patch(id, (j) => ({ ...j, asking: null }));
    resolve(allowed);
  }

  /** Whether any running job is waiting on the user (the island says so). */
  needsAnswer = (): boolean => this.jobs.some((job) => job.status === 'running' && !!job.asking);

  /** Asking the user: the job's card shows the question with two buttons, and the job waits for the answer. */
  private askUserTool(): AgentTool<{ question?: unknown; allow?: unknown; refuse?: unknown }> {
    return {
      name: 'ask_user',
      app: 'AskLaava',
      kind: 'look',
      description:
        "Asks the user a yes-or-no question and waits for the answer: for their OK before something that needs it (sending something they did not ask to send, buying, deleting, signing in or out, anything that cannot be undone), or when you cannot tell what they mean. Say exactly what will happen. Answers {\"allowed\": true} or {\"allowed\": false}; with true you may do that one thing.",
      parameters: {
        type: 'object',
        properties: {
          question: { type: 'string', description: 'The question, saying exactly what will happen, e.g. "Send \'hi\' to Riya on Discord?"' },
          allow: { type: 'string', description: 'The label of the yes button, 1 to 3 words (default "Allow")' },
          refuse: { type: 'string', description: 'The label of the no button, 1 to 3 words (default "Don\'t")' },
        },
        required: ['question'],
      },
      describe: (args) => (typeof args.question === 'string' ? `Asking you: ${args.question}` : 'Asking you'),
      run: async (args, ctx) => {
        const id = ctx.jobId ?? 0;
        const question = typeof args.question === 'string' && args.question.trim() ? args.question.trim() : 'Go ahead?';
        const label = (v: unknown, fallback: string) => (typeof v === 'string' && v.trim() && v.length <= 24 ? v.trim() : fallback);
        const options = [label(args.allow, 'Allow'), label(args.refuse, "Don't")] as const;
        this.patch(id, (j) => ({ ...j, asking: { question, options } }));
        this.emit('asking', id);
        const allowed = await new Promise<boolean>((resolve) => {
          this.waiting.set(id, resolve);
          const timer = setTimeout(() => this.answer(id, false), ASK_TIMEOUT_MS);
          ctx.signal.addEventListener('abort', () => {
            clearTimeout(timer);
            this.waiting.delete(id);
            resolve(false);
          });
        });
        return { summary: allowed ? `You allowed it: ${question}` : `You said no: ${question}`, data: { allowed } };
      },
    };
  }

  /** Uses up one of a job's OKs. */
  private useApproval(id: number): boolean {
    const left = this.approvals.get(id) ?? 0;
    if (left <= 0) return false;
    this.approvals.set(id, left - 1);
    return true;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): readonly AgentJob[] => this.jobs;

  /** Calls `listener` each time the event happens; returns a function that stops it. */
  on(event: AgentEvent, listener: (job: AgentJob) => void): () => void {
    this.eventListeners[event].add(listener);
    return () => this.eventListeners[event].delete(listener);
  }

  getJob = (id: number): AgentJob | undefined => this.jobs.find((job) => job.id === id);

  /**
   * Asks the agent model whether this message is a task it can carry out. If
   * so, a job starts (it keeps running after this returns) and its id comes
   * back; otherwise the reason there is none. Never throws.
   */
  async tryStart(request: string, options: { history?: readonly ChatTurn[]; signal?: AbortSignal } = {}): Promise<TaskCheck> {
    const controller = new AbortController();
    const abortWithCaller = () => controller.abort();
    options.signal?.addEventListener('abort', abortWithCaller);
    const messages = this.conversation(request, options.history ?? []);
    const asked = { at: Date.now(), clock: performance.now() };
    try {
      const turn = await this.complete(messages, [...this.offered(null), SPLIT_TOOL], AbortSignal.any([controller.signal, AbortSignal.timeout(TASK_CHECK_DEADLINE_MS)]));
      if (!turn.calls.length) return { job: null, because: 'conversation' };
      // Several separate things asked in one message: one job each, all at once, each planned from its own first step.
      const split = turn.calls.find((call) => call.name === SPLIT_TOOL.name);
      const tasks = split ? splitTasks(split.args) : [];
      if (tasks.length > 1) {
        const ids = tasks.map((task) => this.start(task, options.history ?? []));
        return { job: ids[0], jobs: ids };
      }
      // A split into one is just that job, planned afresh from its own words.
      const job = this.addJob(tasks[0] ?? request, controller, asked);
      void this.run(job.id, split ? this.conversation(tasks[0] ?? request, options.history ?? []) : messages, split ? null : turn, controller.signal);
      return { job: job.id, jobs: [job.id] };
    } catch (err) {
      // Agent messages used up: said plainly to the user (owner, 2026-11-15: it answered "I cannot open your Gmail").
      if ((err as { plan?: boolean }).plan) return { job: null, because: 'used-up', message: (err as Error).message };
      if (!controller.signal.aborted) console.warn('[Agent] could not check the request:', (err as Error).message);
      return { job: null, because: 'unavailable' };
    } finally {
      // From here on only the job's own stop button ends it, not the chat's.
      options.signal?.removeEventListener('abort', abortWithCaller);
    }
  }

  /** Starts a job for this request without asking whether it is one. */
  start(request: string, history: readonly ChatTurn[] = []): number {
    const controller = new AbortController();
    const job = this.addJob(request, controller);
    void this.run(job.id, this.conversation(request, history), null, controller.signal);
    return job.id;
  }

  /**
   * A job whose steps are given rather than planned by a model (the introduction's demonstration): each tool
   * runs in turn, as any job's would, with the next one's arguments made from what the last one gave. No model
   * is asked and nothing is counted against the plan.
   */
  runScripted(request: string, steps: readonly ((last: unknown) => { tool: string; args: Record<string, unknown> })[], result: (last: unknown) => string): number {
    const controller = new AbortController();
    const job = this.addJob(request, controller);
    void (async () => {
      let last: unknown = null;
      for (const step of steps) {
        const { tool, args } = step(last);
        const outcome = await this.runTool(job.id, tool, args, controller.signal);
        if (controller.signal.aborted) return;
        if ('error' in outcome) return this.finish(job.id, 'failed', outcome.error);
        last = outcome.result;
      }
      this.finish(job.id, 'done', result(last));
    })();
    return job.id;
  }

  /** Runs the same request again as a new job. */
  retry(id: number): number | null {
    const job = this.getJob(id);
    return job ? this.start(job.request) : null;
  }

  /** Stops a running job: the request or tool in flight is aborted and nothing further runs. */
  stop(id: number): void {
    const job = this.getJob(id);
    if (job?.status !== 'running') return;
    this.aborts.get(id)?.abort();
    this.finish(id, 'stopped', 'Stopped before it finished.');
  }

  /** The job in a sentence, for the chat model's view of the conversation. */
  describe(id: number): string {
    const job = this.getJob(id);
    if (!job) return '(a background task)';
    const state = { running: 'still running', done: 'finished', failed: 'failed', stopped: 'stopped by the user' }[job.status];
    return `(Background agent, ${state}. Task: "${job.request}".${job.result ? ` Outcome: ${job.result}` : ''})`;
  }

  private conversation(request: string, history: readonly ChatTurn[]): AgentMessage[] {
    return [{ role: 'system', content: AGENT_SYSTEM_PROMPT }, ...history.slice(-CONTEXT_TURNS).map(({ role, content }) => ({ role, content })), { role: 'user', content: request }];
  }

  /** `asked` is when the user sent the request, if the job is created later than that (after the first plan came back). */
  private addJob(request: string, controller: AbortController, asked = { at: Date.now(), clock: performance.now() }): AgentJob {
    const job: AgentJob = { id: this.nextId++, request, status: 'running', apps: [], steps: [], sources: [], result: null, startedAt: asked.at, durationMs: null };
    this.aborts.set(job.id, controller);
    this.starts.set(job.id, asked.clock);
    this.jobs = [...this.jobs, job];
    this.publish();
    this.emit('started', job.id);
    return job;
  }

  private async run(id: number, messages: AgentMessage[], firstTurn: ModelTurn | null, signal: AbortSignal): Promise<void> {
    let turn = firstTurn;
    let lastStepFailed = false;
    if (firstTurn) this.countCall(id);
    try {
      for (let n = 0; n < MAX_TURNS; n++) {
        if (!turn) {
          // Only a job whose team took most of its calls gets here; past this the server would refuse, saying the plan is used up.
          if ((this.calls.get(id) ?? 0) >= CALLS_PER_TASK) return this.finish(id, 'failed', 'Stopped: it used every step one task may take.');
          this.countCall(id);
          turn = await this.complete(messages, this.offered(id), signal);
        }
        if (signal.aborted) return;
        if (n === 0) turn = this.withCuedSkill(id, turn);
        if (!turn.calls.length) {
          // "Not a task" is an answer to the request, before anything was done. A model that says it after
          // its steps went through (seen with "what's playing?": it looked, then declined) has done the
          // job: what the last step found is the result.
          const steps = this.getJob(id)?.steps ?? [];
          const lastDone = steps[steps.length - 1];
          const declined = turn.text === NOT_A_TASK;
          const unfixed = failedNeverRedone(steps);
          if (declined && lastDone?.status === 'done') this.finish(id, 'done', `${lastDone.label}.`);
          else if (!declined && unfixed) this.finish(id, 'failed', `${plainResult(turn.text)}\nBut one step did not work: ${unfixed.label}${unfixed.detail ? ` (${unfixed.detail.split(/[.(]/)[0].trim()})` : ''}.`);
          else this.finish(id, lastStepFailed || declined ? 'failed' : 'done', declined ? "That isn't something an agent can do yet." : plainResult(turn.text));
          return;
        }
        messages.push(turn.message);
        for (const call of turn.calls) {
          const outcome = await this.runTool(id, call.name, call.args, signal);
          if (signal.aborted) return;
          if ('final' in outcome && outcome.final) {
            // The tool wrote the answer itself (a research report): it is the job's result, word for word.
            this.finish(id, 'done', outcome.final);
            return;
          }
          lastStepFailed = 'error' in outcome;
          messages.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(outcome) });
        }
        turn = null;
      }
      this.finish(id, 'failed', `Stopped after ${MAX_TURNS} rounds without finishing.`);
    } catch (err) {
      if (!signal.aborted) this.finish(id, 'failed', (err as Error).message);
    }
  }

  /**
   * A request that plainly calls for a skill (a website, a trip plan: the team skill) has it loaded as its first
   * step, in place of whatever the model planned first. The models skip use_skill: on 2026-11-16 gpt-oss-120b built
   * "a website for my bakery" alone, as one file in ten seconds, twice in two tries. The skill's own gate still
   * decides whether a team is worth it. The model's first answer is still asked for and then set aside, as it is the
   * request the server counts as the user's task.
   */
  private withCuedSkill(id: number, turn: ModelTurn): ModelTurn {
    const skill = cuedSkill(this.getJob(id)?.request ?? '');
    if (!skill || !turn.calls.length || turn.calls.some((call) => call.name === 'use_skill')) return turn;
    const call = { id: `skill-${skill.id}`, name: 'use_skill', args: { name: skill.id } };
    return {
      ...turn,
      text: '',
      calls: [call],
      message: { role: 'assistant', content: null, tool_calls: [{ id: call.id, type: 'function', function: { name: call.name, arguments: JSON.stringify(call.args) } }] },
    };
  }

  /**
   * Runs one tool as one step in the log. A failure is returned (for the model to react to), not thrown.
   * `member` is a team member making the call: the tool comes from its own tools, its steps carry its title
   * ("Designer · Wrote Desktop/Site/style.css"), and a tool that writes the job's answer (research) gives the member
   * that answer to work with instead of ending the job, its sources added to the job's.
   */
  private async runTool(
    id: number,
    name: string,
    args: Record<string, unknown>,
    signal: AbortSignal,
    member?: { title: string; tools: readonly AgentTool[] }
  ): Promise<{ result: unknown; final?: string } | StepResult> {
    const tool = (member?.tools ?? this.tools).find((t) => t.name === name);
    const named = (label: string) => (member ? `${member.title} · ${label}` : label);
    // A member reaching for a tool it was not given did nothing, so its step is not one that "changed something and failed".
    const stepId = this.addStep(id, named(tool ? tool.describe(args) : `Tried “${name}”, which it cannot do`), tool ? kindOf(tool, args) : null, tool?.app, tool || !member ? name : undefined);
    try {
      if (!tool) throw new Error(`There is no tool named ${name}.`);
      // A long tool's stages go on the trail as steps of their own; the tool's own step is the last, when it ends.
      let stage: number | null = null;
      const progress = (label: string, kind: ActivityKind) => {
        if (signal.aborted) return;
        if (stage !== null) this.endStep(id, stage, { status: 'done' });
        stage = this.addStep(id, named(label), kind, tool.app, name);
      };
      const outcome = await tool.run(args, { signal, jobId: id, request: this.getJob(id)?.request, progress, approved: () => this.useApproval(id) });
      if (signal.aborted) return { error: 'Stopped.' };
      if (stage !== null) this.endStep(id, stage, { status: 'done' });
      this.endStep(id, stepId, { status: 'done', label: named(outcome.summary) });
      const read = outcome.sources;
      if (outcome.needs) this.patch(id, (j) => ({ ...j, needs: outcome.needs }));
      if (outcome.final && !member) this.patch(id, (j) => ({ ...j, sources: read ?? [] }));
      else if (read?.length) this.patch(id, (j) => ({ ...j, sources: [...j.sources, ...read.filter((s) => !j.sources.some((had) => had.url === s.url))] }));
      if (outcome.showsElsewhere) this.emit('shownElsewhere', id);
      if (member) return { result: outcome.data, summary: outcome.summary };
      return { result: outcome.data, ...(outcome.final ? { final: outcome.final } : {}) };
    } catch (err) {
      const message = (err instanceof Error && err.message) || 'It failed, with no reason given.';
      if (!signal.aborted) this.endStep(id, stepId, { status: 'failed', detail: message });
      return { error: message };
    }
  }

  private elapsed(id: number): number {
    return Math.round(performance.now() - (this.starts.get(id) ?? performance.now()));
  }

  private addStep(id: number, label: string, kind: ActivityKind | null, app?: string, tool?: string): number {
    const job = this.getJob(id);
    const stepId = (job?.steps.length ?? 0) + 1;
    this.patch(id, (j) => ({
      ...j,
      apps: app && !j.apps.includes(app) ? [...j.apps, app] : j.apps,
      steps: [...j.steps, { id: stepId, label, status: 'running', kind, detail: null, endedAtMs: null, tool }],
    }));
    return stepId;
  }

  private endStep(id: number, stepId: number, change: Partial<AgentStep>): void {
    const endedAtMs = this.elapsed(id);
    this.patch(id, (j) => ({ ...j, steps: j.steps.map((s) => (s.id === stepId ? { ...s, ...change, endedAtMs } : s)) }));
  }

  private finish(id: number, status: Exclude<AgentStatus, 'running'>, result: string): void {
    if (this.getJob(id)?.status !== 'running') return;
    const durationMs = this.elapsed(id);
    this.aborts.delete(id);
    this.starts.delete(id);
    this.approvals.delete(id);
    this.waiting.delete(id);
    this.unlocked.delete(id);
    this.boards.delete(id);
    this.calls.delete(id);
    // A step cut short by a stop or a failure is closed, so the log never shows work still "running".
    this.patch(id, (j) => ({
      ...j,
      status,
      result,
      durationMs,
      asking: null,
      steps: j.steps.map((s) => (s.status === 'running' ? { ...s, status: 'failed', detail: status === 'stopped' ? 'Stopped' : 'Did not finish', endedAtMs: durationMs } : s)),
    }));
    const job = this.getJob(id);
    (globalThis as { __lastAgentJob?: AgentJob }).__lastAgentJob = job;
    console.info('[Agent] finished', { status, ms: durationMs, request: job?.request, steps: job?.steps.map((s) => `${s.status}:${s.label}@${s.endedAtMs}ms`) });
    this.emit('finished', id);
  }

  private emit(event: AgentEvent, id: number): void {
    const job = this.getJob(id);
    if (job) for (const listener of this.eventListeners[event]) listener(job);
  }

  private patch(id: number, change: (job: AgentJob) => AgentJob): void {
    this.jobs = this.jobs.map((job) => (job.id === id ? change(job) : job));
    this.publish();
  }

  private publish(): void {
    for (const listener of this.listeners) listener();
  }
}
