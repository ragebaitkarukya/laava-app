/**
 * What an agent can do. A tool is one direct action (an API call, an exact
 * URL, a native command), never a simulated click or keystroke. Tools are
 * grouped into integrations (Chrome, later Gmail, Notion...): adding an app
 * means writing one file of tools and listing it in `integrations/index.ts`.
 */

export interface ToolContext {
  /** Aborted when the user stops the agent; every tool must give up promptly. */
  signal: AbortSignal;
  /** The job this step belongs to: jobs run at the same time, so a tool that remembers something keeps it per job. */
  jobId?: number;
  /** What the user asked for, in their words: a tool that changes something irreversible checks it was asked for. */
  request?: string;
  /** Uses up one OK the user gave this job (with ask_user) for something that needs it; false when there is none. */
  approved?: () => boolean;
  /** A long tool's stages, each shown on the job's trail as it starts ("Reading nasa.gov"). */
  progress?: (label: string, kind: ActivityKind) => void;
}

/**
 * What a step is doing, in a word. It picks the small drawing shown beside the
 * job while the step runs (components/agents/ActivityIcon.tsx), so the user
 * sees the kind of work at a glance without reading the line.
 */
export type ActivityKind = 'app' | 'close' | 'search' | 'look' | 'read' | 'write' | 'folder' | 'move' | 'copy' | 'bin' | 'open' | 'web' | 'video' | 'music' | 'mail';

/** A web page a job read, shown to the user as where its answer came from. */
export interface Source {
  title: string;
  url: string;
}

export interface ToolOutcome {
  /** What happened, for the activity log, in plain words ("Opened it in Chrome"). */
  summary: string;
  /** The job could not go on without something the user must add first (the AskLaava extension in Chrome, for research). */
  needs?: 'chrome';
  /** What the model gets back to plan its next step with. */
  data: unknown;
  /** The result is now on screen in another app (a page opened in the browser), so AskLaava's panel should get out of its way. */
  showsElsewhere?: boolean;
  /** Pages this step read: listed on the job's card as its sources. */
  sources?: Source[];
  /**
   * The job's finished answer, written by the tool itself (a research report): the job ends with it, as is, and
   * its sources are exactly `sources`, in their order (the report cites them by number).
   */
  final?: string;
}

export interface AgentTool<Args = Record<string, unknown>> {
  name: string;
  /** The app this tool works in, as shown on the agent's card ("Chrome"). */
  app: string;
  /** The kind of work this is; a function when it depends on the arguments (a page or a video). */
  kind: ActivityKind | ((args: Args) => ActivityKind);
  /** For the model: what the tool does and when to use it. */
  description: string;
  /** JSON Schema of the arguments, as the model sees it. */
  parameters: { type: 'object'; properties: Record<string, object>; required: string[] };
  /** The activity-log line while the tool runs ("Finding Wemmbu on YouTube"). */
  describe(args: Args): string;
  /** Runs the action. Throws an Error with a user-readable message when it cannot be done. */
  run(args: Args, ctx: ToolContext): Promise<ToolOutcome>;
}

export interface Integration {
  id: string;
  /** Shown to the user ("Chrome", "Gmail"). */
  name: string;
  /** For the user, in Settings: what agents can do with it, in a sentence. */
  summary: string;
  /**
   * Words that suggest a message may be a job for this integration. Only a
   * message matching some integration's cues is put to the agent model (which
   * then decides); everything else goes straight to chat with no extra request.
   */
  cues: RegExp;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- each tool validates its own arguments
  tools: readonly AgentTool<any>[];
}

/** A required string argument, trimmed; throws a message the model can act on when it is missing. */
export function requireString(args: Record<string, unknown>, key: string): string {
  const value = args[key];
  if (typeof value !== 'string' || !value.trim()) throw new Error(`Missing "${key}".`);
  return value.trim();
}
