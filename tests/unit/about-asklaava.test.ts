import { describe, expect, it } from 'vitest';
import { buildLaavaMessages } from '../../src/lib/laava-persona';

const system = (text: string) => String(buildLaavaMessages([{ role: 'user', content: text }])[0].content);

describe('what AskLaava says about itself', () => {
  it('always carries the facts: an on-screen companion, made by Manas, answers from models run by other companies', () => {
    const s = system('what is 2 + 2?');
    expect(s).toContain('your on-screen companion');
    expect(s).toContain('made by Manas');
    expect(s).toContain('Never claim you run locally');
    expect(s).not.toContain('AskLaava Privacy Policy');
  });

  it('adds the privacy policy and terms to a question about AskLaava itself', () => {
    for (const q of ['who exactly are you, who made you, and what API keys do you use?', 'do you run on my device?', 'is my data private?']) {
      const s = system(q);
      expect(s, q).toContain('AskLaava Privacy Policy');
      expect(s, q).toContain('Terms of Service');
    }
  });
});
