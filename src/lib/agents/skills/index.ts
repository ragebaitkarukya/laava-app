/**
 * Skills: detailed instructions an agent loads only when a task calls for them, so the agent's usual prompt stays
 * short (the free models refuse long requests) and a skill can be as thorough as it needs to be.
 *
 * The agent sees each skill's name and when to use it; it calls use_skill to read the whole skill, then follows
 * it. To add a skill: write it in a file beside this one and list it in SKILLS. Nothing else changes.
 */

import type { AgentTool, ToolContext } from '../tools';
import { TEAM_SKILL } from './team';

export interface Skill {
  /** What the agent passes to use_skill. */
  id: string;
  /** When to use it, in one sentence, for the agent's menu. */
  when: string;
  /** The whole skill: what the agent reads and follows. */
  instructions: string;
  /**
   * Tools offered to the agent only once it has loaded this skill (they would only lengthen every other request,
   * and the free models refuse long ones). They still have to exist among the agent's tools.
   */
  tools?: readonly string[];
  /**
   * Requests that plainly call for this skill: the job loads it before its first step, whatever the model planned
   * (the models skip use_skill; see AgentHub). The skill's own instructions still decide what to do with it.
   */
  cue?: RegExp;
}

export const SKILLS: readonly Skill[] = [TEAM_SKILL];

/** The skill a request plainly calls for, if any. */
export const cuedSkill = (request: string, skills: readonly Skill[] = SKILLS): Skill | undefined => skills.find((s) => s.cue?.test(request));

/** The menu of skills, one line each, for the agent's prompt. */
export function skillsMenu(skills: readonly Skill[] = SKILLS): string {
  return skills.map((s) => `"${s.id}": ${s.when}`).join('; ');
}

/** `loaded` hears of each skill a job loads (to offer the tools that come with it). */
export function useSkillTool(skills: readonly Skill[] = SKILLS, loaded?: (skill: Skill, ctx: ToolContext) => void): AgentTool<{ name?: unknown }> {
  return {
    name: 'use_skill',
    app: 'AskLaava',
    kind: 'look',
    description: `Loads one of AskLaava's skills: detailed instructions for a kind of task, to follow from then on. Call it first when a task matches one. Skills: ${skillsMenu(skills)}.`,
    parameters: { type: 'object', properties: { name: { type: 'string', enum: skills.map((s) => s.id), description: 'The skill to load' } }, required: ['name'] },
    describe: () => 'Working out how to go about it',
    async run(args, ctx) {
      const skill = skills.find((s) => s.id === args.name);
      if (!skill) throw new Error(`There is no skill "${String(args.name)}". Skills: ${skills.map((s) => s.id).join(', ')}.`);
      loaded?.(skill, ctx);
      return { summary: 'Worked out how to go about it', data: { skill: skill.id, instructions: skill.instructions, ...(skill.tools?.length ? { now_available: skill.tools } : {}) } };
    },
  };
}
