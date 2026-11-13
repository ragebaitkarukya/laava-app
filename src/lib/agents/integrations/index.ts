/**
 * The apps agents can work with. To add one (Gmail, Notion...): write its
 * tools in a file beside this one and list it here. Nothing else changes.
 */

import type { AgentTool, Integration } from '../tools';
import { apps } from './apps';
import { chrome } from './chrome';
import { connected } from './connected';
import { files } from './files';
import { media } from './media';
import { screen } from './screen';
import { web } from './web';

export const INTEGRATIONS: readonly Integration[] = [apps, media, files, chrome, screen, web, connected];

export const ALL_TOOLS: readonly AgentTool[] = INTEGRATIONS.flatMap((integration) => integration.tools);

/** The user asked for background work in so many words, whatever the app. */
const BACKGROUND_CUES = /\bin the background\b|\b(?:notify|tell|ping) me when\b|\blet me know when\b/i;

/**
 * Whether a message is worth putting to the agent model. A cheap first pass
 * only: the model makes the real decision, and declines questions that merely
 * contain one of these words ("how do I open a jar?").
 */
export function mayBeTask(message: string): boolean {
  return BACKGROUND_CUES.test(message) || INTEGRATIONS.some((integration) => integration.cues.test(message));
}
