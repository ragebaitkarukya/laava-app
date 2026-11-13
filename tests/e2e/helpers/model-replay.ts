import type { Page } from '@playwright/test';

/**
 * Replaces the model proxy inside the page with a deterministic SSE replay so
 * e2e tests drive the real companion UI without depending on a live model.
 * The lesson request (identified by its system prompt) streams `lessonLines`
 * one line per `intervalMs`, pausing `stallMs` after line `stallAfter`; every
 * other chat completion streams `chatReply`.
 */
export interface ModelReplay {
  lessonLines: string[];
  intervalMs: number;
  stallAfter?: number;
  stallMs?: number;
  chatReply?: string;
}

export async function installModelReplay(page: Page, replay: ModelReplay): Promise<void> {
  await page.addInitScript((r: ModelReplay) => {
    const realFetch = window.fetch.bind(window);
    const encoder = new TextEncoder();
    const sse = (content: string) =>
      encoder.encode(`data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`);
    const sleep = (ms: number) => new Promise((res) => setTimeout(res, ms));

    window.fetch = async (input, init) => {
      const url = String(input instanceof Request ? input.url : input);
      if (!url.includes('/chat/completions')) return realFetch(input, init);
      const isLesson = typeof init?.body === 'string' && init.body.includes("AskLaava's visual explainer");
      const signal = init?.signal ?? undefined;

      const body = new ReadableStream<Uint8Array>({
        async start(controller) {
          try {
            if (isLesson) {
              for (let i = 0; i < r.lessonLines.length; i++) {
                await sleep(i === r.stallAfter ? r.stallMs ?? 0 : r.intervalMs);
                if (signal?.aborted) return controller.close();
                controller.enqueue(sse(r.lessonLines[i] + '\n'));
              }
            } else {
              for (const word of (r.chatReply ?? 'Here is the idea.').split(' ')) {
                await sleep(15);
                controller.enqueue(sse(word + ' '));
              }
            }
            controller.enqueue(encoder.encode('data: [DONE]\n\n'));
            controller.close();
          } catch (err) {
            controller.error(err);
          }
        },
      });
      return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
    };
  }, replay);
}

/** Opens the companion chat with its shortcut (retrying until the app has mounted) and sends a question. */
export async function askInChat(page: Page, question: string): Promise<void> {
  const { expect } = await import('@playwright/test');
  const prompt = page.getByRole('textbox', { name: 'Prompt' }).filter({ visible: true });
  await expect(async () => {
    // A click on the closed island opens the chat (Alt + Space listens instead).
    if (!(await prompt.isVisible())) await openTheChat(page);
    await expect(prompt).toBeVisible({ timeout: 1500 });
  }).toPass({ timeout: 15_000 });
  await prompt.fill(question);
  await prompt.press('Enter');
}

/**
 * Opens the island on the chat the way a person does with the pointer: onto the island (it opens), then the
 * Chat tab. (Alt + Space listens instead of opening the chat.)
 */
export async function openTheChat(page: Page): Promise<void> {
  const island = page.locator('.laava-island');
  if (!['home', 'chat', 'settings'].includes((await island.getAttribute('data-view')) ?? '')) {
    await island.getByRole('button', { name: /^(?:Summon AskLaava|Open AskLaava)/ }).first().click({ force: true });
  }
  await page.waitForFunction(() => ['home', 'chat', 'settings'].includes(document.querySelector('.laava-island')?.getAttribute('data-view') ?? ''));
  if ((await island.getAttribute('data-view')) !== 'chat') await page.locator('[data-layer][data-active="true"]').getByRole('tab', { name: 'Chat' }).click({ force: true });
}
