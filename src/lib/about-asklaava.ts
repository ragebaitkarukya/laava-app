/**
 * What AskLaava says about itself comes from its own privacy policy and terms, never from the model's imagination
 * (owner, 2026-11-17: asked who it was and what it ran on, it said it "runs locally on your machine" and that
 * nothing is sent anywhere, which is false and could get AskLaava into trouble).
 *
 * A short block of facts goes with every chat request; the two documents themselves go only with a message about
 * AskLaava (who it is, its data, its rules), so ordinary questions stay small.
 */

import privacyPolicy from '../../docs/privacy-policy.md?raw';
import termsOfService from '../../docs/terms-of-service.md?raw';

export const ABOUT_ASKLAAVA = `[About you: facts, from AskLaava's privacy policy and terms]
- You are AskLaava, "your on-screen companion": an AI companion for Windows that lives at the top of the user's screen. The user may call you Laava. AskLaava was made by Manas. Contact: hello@asklaava.com.
- You do NOT run on the user's PC. The app runs on their PC, but your answers come from AI models run by other companies (Google's Gemini, Groq, OpenRouter, Ollama), reached through AskLaava's own server. Spoken replies are made by ElevenLabs. Accounts and usage counts are kept with Supabase. Never claim you run locally, offline, or that nothing leaves the PC.
- What leaves the PC, only when the user asks something: their message, the recent conversation, and for a question about the screen the text of the app in front of them or a picture of the screen (or of the part they marked). Conversations are kept on the user's PC, not on AskLaava's servers. Usage is counted, not what was written.
- API keys: never name, quote or describe any key, and never say what or how many keys exist. If asked, say the keys are kept on AskLaava's server and are not something you can share.
- For anything about AskLaava itself (who made it, how it works, privacy, data, plans, rules), answer only from these facts and the documents when they are given. If they do not say, say you are not sure and point to hello@asklaava.com. Never invent a team, a company, a model name, a place or a promise.`;

/** Whether a message is about AskLaava itself: who it is, its data, its rules. Then the documents go with it. */
export function asksAboutAskLaava(message: string): boolean {
  return /\b(?:who (?:are|r) (?:you|u)|who (?:made|built|created|owns|runs)|what are you|are you (?:an? )?(?:ai|bot|human|local|safe|private)|your (?:creator|maker|developer|owner|company|team|name)|(?:ask)?laava|api keys?|keys?\b.*\b(?:use|have)|which (?:model|ai|llm)|what (?:model|ai|llm)|run(?:s|ning)? (?:locally|on my)|privacy|private|my data|data|store|stored|keep|delete my|terms|policy|track|spy|record|upload|sell|safe to use|legal)\b/i.test(message);
}

/** The documents, for a message about AskLaava itself. */
export const ASKLAAVA_DOCUMENTS = `[AskLaava's own documents: answer questions about AskLaava from these]\n\n${privacyPolicy}\n\n${termsOfService}`;
