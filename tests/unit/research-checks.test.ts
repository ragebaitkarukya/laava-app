// @vitest-environment jsdom
/**
 * Research that can be trusted (owner, 2026-11-16: asked for edtech companies like Physics Wallah, it called
 * Byju's active with "15 lakh students" and gave contact@pw.live, which does not exist): facts only from the
 * page's own words, figures only from the notes, contact details only as a company's own site publishes them,
 * each company's own site crawled and its recent news read, and what could not be checked said plainly.
 */
import { describe, expect, it } from 'vitest';
import { contactsOn, looksLikePhone, stripContacts } from '../../src/lib/research/contacts.ts';
import { keepSupported, onPage, ownSite, ownSiteLinks, readPage, research, rootOf, trustOf, type ResearchDeps } from '../../src/lib/research/research.ts';

const filler = 'This paragraph explains the topic in plenty of careful detail for readers who want to know more. '.repeat(5);

describe('contact details are read off the page, never written by a model', () => {
  it('finds mailto and tel links, structured data and footer text, and ignores image names, prices and years', () => {
    const html = `<html><head><script type="application/ld+json">{"@type":"Organization","contactPoint":{"telephone":"+91-80-4718-5000","email":"care@acme.in"}}</script></head>
      <body><article><p>${filler}</p><p>Fees from Rs 4,999 for 2025-2026.</p><img src="logo@2x.png"></article>
      <footer>Write to <a href="mailto:Support@Acme.in?subject=Hi">us</a>. Toll free: 1800 120 456 456. © 2019-2026 sentry@sentry.io hello@example.com</footer></body></html>`;
    const found = contactsOn(html, 'https://acme.in/contact');
    expect(found.filter((c) => c.kind === 'email').map((c) => c.value)).toEqual(['support@acme.in', 'care@acme.in']);
    expect(found.filter((c) => c.kind === 'phone').map((c) => c.value)).toEqual(['+91-80-4718-5000', '1800 120 456 456']);
    expect(found.every((c) => c.url === 'https://acme.in/contact')).toBe(true);
  });

  it('tells a phone number from a year range or an amount', () => {
    expect(looksLikePhone('+91 98765 43210')).toBe(true);
    expect(looksLikePhone('080-4718-5000')).toBe(true);
    expect(looksLikePhone('2019-2026')).toBe(false);
    expect(looksLikePhone('4999')).toBe(false);
  });

  it('takes any e-mail or phone number out of what a model wrote', () => {
    expect(stripContacts('Write to contact@pw.live or call +91 98765 43210 today.')).toBe('Write to  or call  today.');
  });
});

describe('keeping the model to what the pages say', () => {
  const page = "BYJU'S was admitted to insolvency proceedings in July 2024, and most of its centres have since closed. It once claimed over 150 million registered students.";

  it('keeps a fact whose words and figures are on the page', () => {
    expect(onPage("BYJU'S entered insolvency in July 2024.", "BYJU'S was admitted to insolvency proceedings in July 2024", page)).toBe(true);
  });

  it('drops a fact whose quote is not on the page, or whose figures are not (the model remembering)', () => {
    expect(onPage("BYJU'S has 15 lakh students.", "BYJU'S has 15 lakh students and is growing fast", page)).toBe(false);
    expect(onPage("BYJU'S has 15 lakh students.", 'It once claimed over 150 million registered students', page)).toBe(false);
    expect(onPage('It closed.', 'closed', page)).toBe(false);
  });

  it('takes out of the report each point or sentence with a figure no note has, and keeps the rest', () => {
    const material = "[1] News — dated 2024-07-16\n- BYJU'S entered insolvency in July 2024.";
    const { report, dropped } = keepSupported(
      "BYJU'S entered insolvency in July 2024 [1]. It has 15 lakh students.\n\n## What the sources say\n- Insolvency in 2024 [1].\n- Valued at 22 billion dollars [1].\n| Name | Students |\n| --- | --- |\n| BYJU'S | 15 lakh |",
      material
    );
    expect(report).toContain("BYJU'S entered insolvency in July 2024 [1].");
    expect(report).toContain('- Insolvency in 2024 [1].');
    expect(report).not.toMatch(/15 lakh|22 billion/);
    expect(report).toContain('| Name | Students |');
    expect(dropped).toHaveLength(3);
  });
});

describe("finding a company's own site", () => {
  it('skips data-broker, reference and social sites and takes the one named after it', () => {
    const results = [
      { title: 'Vedantu - Crunchbase', url: 'https://www.crunchbase.com/organization/vedantu', snippet: '' },
      { title: 'Vedantu - Wikipedia', url: 'https://en.wikipedia.org/wiki/Vedantu', snippet: '' },
      { title: 'Vedantu: Live Online Classes', url: 'https://www.vedantu.com/live-classes', snippet: '' },
    ];
    expect(ownSite('Vedantu', results)).toBe('https://www.vedantu.com/');
    expect(ownSite('Physics Wallah', [{ title: 'PW (PhysicsWallah) | LeadIQ', url: 'https://leadiq.com/c/pw', snippet: '' }, { title: 'Physics Wallah - Best Online Learning Platform', url: 'https://www.pw.live/', snippet: '' }])).toBe('https://www.pw.live/');
    expect(ownSite('Nobody Co', [{ title: 'Something else', url: 'https://other.example/', snippet: '' }])).toBeNull();
  });

  it("follows the home page's own links to its contact and about pages, not other sites'", () => {
    const home = readPage(`<html><body><article><p>${filler}</p><a href="/about-us">About us</a><a href="/contact">Contact us</a><a href="https://twitter.com/acme/contact">Contact on X</a><a href="/courses">All courses</a></article></body></html>`, 'https://www.acme.in/');
    expect(ownSiteLinks(home)).toEqual(['https://www.acme.in/contact', 'https://www.acme.in/about-us']);
  });

  it('ranks data-broker sites with social sites, and treats co.in addresses as one site', () => {
    expect(trustOf('https://www.cbinsights.com/company/x')).toBe(0);
    expect(trustOf('https://leadiq.com/c/x')).toBe(0);
    expect(rootOf('support.acme.co.in')).toBe('acme.co.in');
  });
});

describe('research about named companies', () => {
  const page = (title: string, body: string, extra = '') => `<html><head><title>${title}</title></head><body><article>${body.split('\n').map((p) => `<p>${p}</p>`).join('')}<p>${filler}</p>${extra}</article><footer>${''}</footer></body></html>`;
  const web: Record<string, string> = {
    'https://inc42.com/edtech-list': page('Top edtech startups in India', "Vedantu and BYJU'S are among India's best known edtech companies.\nVedantu runs live online classes for school students."),
    'https://www.broker.cbinsights.com/pw': page('PW competitors | CB Insights', 'Competitors include Vedantu. Contact vedantu at sales@vedantu-leads.com.'),
    'https://www.vedantu.com/': page('Vedantu: Live Online Classes', 'Vedantu offers live online tutoring for classes 6 to 12.', '<a href="/contact-us">Contact us</a>'),
    'https://www.vedantu.com/contact-us': page('Contact Vedantu', 'Reach our team any time.', '<a href="mailto:support@vedantu.com">support@vedantu.com</a> Call us: +91 80 4718 5000'),
    'https://www.reuters.com/byjus-insolvency': page("BYJU'S admitted to insolvency | Reuters", "India's BYJU'S was admitted to insolvency proceedings in July 2024.", '<meta property="article:published_time" content="2026-02-01">'),
    'https://www.thehindu.com/vedantu-2026': page('Vedantu in 2026 | The Hindu', 'Vedantu opened new learning centres in 2026.'),
  };
  const search = async (q: string) => {
    if (/vedantu official/i.test(q)) return [{ title: 'Vedantu - Crunchbase', url: 'https://www.crunchbase.com/organization/vedantu', snippet: '' }, { title: 'Vedantu: Live Online Classes', url: 'https://www.vedantu.com/', snippet: '' }];
    if (/byju'?s official/i.test(q)) return [];
    if (/byju'?s news/i.test(q)) return [{ title: "BYJU'S admitted to insolvency", url: 'https://www.reuters.com/byjus-insolvency', snippet: '2026' }];
    if (/vedantu news/i.test(q)) return [{ title: 'Vedantu in 2026', url: 'https://www.thehindu.com/vedantu-2026', snippet: '2026' }];
    return [
      { title: 'Top edtech startups in India', url: 'https://inc42.com/edtech-list', snippet: 'edtech companies like physics wallah' },
      { title: 'PW competitors', url: 'https://www.broker.cbinsights.com/pw', snippet: 'competitors of physics wallah' },
    ];
  };
  const fetched: string[] = [];
  const fetchPage = async (url: string) => {
    fetched.push(url);
    if (!(url in web)) throw new Error('HTTP 404');
    return web[url];
  };
  const ask: ResearchDeps['ask'] = async (messages) => {
    const [system, user] = [messages[0].content, messages[1].content];
    if (system.startsWith('You plan web research')) return '{"subQuestions":["Which edtech companies are like Physics Wallah?","How can they be contacted?"],"queries":["edtech companies like physics wallah 2026"],"recent":true,"entities":true,"contacts":true}';
    if (system.startsWith('You list the named things')) return '{"entities":["Vedantu","BYJU\'S","Made Up Learning"]}';
    if (system.startsWith('You check research for gaps')) return '{"open":[],"queries":[],"follow":[]}';
    if (system.startsWith('You take research notes')) {
      if (user.includes('best known edtech')) return '{"facts":[{"about":0,"fact":"Vedantu and BYJU\'S are well known Indian edtech companies.","quote":"Vedantu and BYJU\'S are among India\'s best known edtech companies."},{"about":0,"fact":"BYJU\'S has 15 lakh students.","quote":"BYJU\'S has 15 lakh students across India"}]}';
      if (user.includes('insolvency')) return '{"facts":[{"about":0,"fact":"BYJU\'S was admitted to insolvency proceedings in July 2024.","quote":"BYJU\'S was admitted to insolvency proceedings in July 2024"}]}';
      if (user.includes('new learning centres')) return '{"facts":[{"about":0,"fact":"Vedantu opened new learning centres in 2026.","quote":"Vedantu opened new learning centres in 2026."}]}';
      if (user.includes('classes 6 to 12')) return '{"facts":[{"about":0,"fact":"Vedantu offers live online tutoring for classes 6 to 12.","quote":"Vedantu offers live online tutoring for classes 6 to 12."}]}';
      return '{"facts":[]}';
    }
    // The writer: it is given dated notes and no contact details, and it tries to slip some in anyway.
    expect(user).toContain('insolvency');
    expect(user).not.toContain('15 lakh');
    expect(user).not.toContain('@');
    return "Vedantu is an active edtech company like Physics Wallah [2][3]; BYJU'S has been in insolvency since July 2024 [4].\n\n## What the sources say\n- Vedantu teaches classes 6 to 12 [2].\n- BYJU'S has 15 lakh students [1].\n- Write to contact@pw.live for PW.";
  };

  it('crawls each company’s own site for its contacts, reads its recent news, and says what it could not check', async () => {
    const stages: string[] = [];
    const result = await research('Find edtech companies like Physics Wallah, with their contact details', { search, fetchPage, ask, progress: (l) => stages.push(l), today: '2026-11-16' });

    // Vedantu's own site was crawled: home page, then its contact page found by following its own link.
    expect(fetched).toContain('https://www.vedantu.com/');
    expect(fetched).toContain('https://www.vedantu.com/contact-us');
    expect(stages).toContain("Finding Vedantu's own site");
    expect(stages).toContain("Checking recent news on BYJU'S");
    // A made-up name in the model's list is never checked.
    expect(stages.join(' ')).not.toContain('Made Up Learning');

    // Contacts: only as Vedantu's own site publishes them, with the page they were read on.
    const table = result.report.slice(result.report.indexOf('## Contact details'));
    expect(table).toContain('| Vedantu | support@vedantu.com | +91 80 4718 5000 | vedantu.com [');
    expect(result.report).not.toContain('sales@vedantu-leads.com');
    expect(result.report).not.toContain('contact@pw.live');
    expect(result.sources.map((s) => s.url)).toContain('https://www.vedantu.com/contact-us');

    // The remembered figure never got into the notes; the writer's copy of it is taken out.
    expect(result.report).not.toContain('15 lakh');
    expect(result.report).toContain('insolvency since July 2024');

    // What could not be checked is said plainly.
    expect(result.report).toContain("## What I couldn't verify");
    expect(result.report).toContain("BYJU'S: its own site could not be found");
  });
});
