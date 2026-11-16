/**
 * The team skill: how the lead agent decides whether a task needs a team of sub-agents, and if so how it casts,
 * briefs, runs, merges and checks one with run_team (the engine is lib/agents/team.ts).
 *
 * Distilled from the owner's research on coordinating agents (DEEPRESEARCH.txt; its numbers are kept) and adapted
 * to this runtime: members are model loops inside one job, the team board stands in for a shared workspace,
 * ask_user only asks yes or no, and a job has 20 member turns. Written as plain instructions a mid-size model follows.
 */

import type { Skill } from './index';

const INSTRUCTIONS = `TEAM SKILL: plan and run a team of sub-agents inside this one job.

WHAT A TEAM IS FOR
A team buys separate contexts (each member reads only its own slice) and parallel work. It is not role-play. On work that splits into independent parts, a lead-run team beats one agent by 80-90%; on tightly coupled step-by-step work every kind of team loses 39-70%. A team costs 3-10 times the tokens, and members working unchecked multiply errors up to 17 times (a lead who checks keeps it near 4). So: a team only for big work with separate parts, one writer at a time, and you, the lead, check everything.

HOW IT WORKS HERE
run_team starts each member as its own model loop with a blank context: only its brief (your run_team fields), the roster and the team board. It never sees this conversation or the user. Waves run in order (at most 3); the members of a wave work at the same time. Members post short notes to the board and read it; later waves see earlier packets. Each member ends with an I-PASS packet, and you get every packet and post back. The engine enforces: at most 3 members in all for the whole job, any later verifier included (AskLaava runs on free models, which cannot carry more); per wave one member at most keeps tools that change things (the rest become read-only); verifiers are read-only; in T3 and T4 every member is read-only; all members together get 20 turns in this job (2-8 each), so each must be able to finish in a few turns.

STEP 1. THE GATE: TEAM OR ALONE
Pin down six things: the goal (commander's intent), the deliverable and its format, the audience, hard constraints (budget, dates, tech, word count, place), input artifacts (files, links), critical unknowns.
Ask only when the request has a blocking ambiguity: two reasonable readings need completely different teams or deliverables ("help me prepare for my big launch"). Then ask ONE yes-or-no question with ask_user that proposes your default reading ("Make it a one-page site for your YouTube channel, with your latest videos and a contact form?"); if the answer is no, stop and say in one sentence what you need to know. Otherwise never ask: choose sensible defaults, put them in assumptions so every member shares them, and mention the important ones when you report.
Score the task, each 0, 1 or 2:
- B, breadth: 0 = one topic, 1-2 lookups; 1 = 2-3 independent parts; 2 = 4 or more independent workstreams.
- C, context load: 0 = under 3,000 tokens to read; 1 = 3,000-15,000; 2 = more (long documents, many pages, broad search).
- S, specialty spread: 0 = one skill set; 1 = 2-3 domain frameworks; 2 = conflicting stances (builder against auditor) or many tools.
- V, stakes: 0 = low (a brainstorm, a short email); 1 = moderate (working code, a business or multi-constraint plan); 2 = high (legal, money, health, security).
- P, coupling: 0 = independent parts, or parts that meet at an interface fixed up front; -2 = staged (A, then B, then C); -4 = every step needs the exact state the last one left (a puzzle, one surgical edit in one file).
Score = B + C + S + V + P.
- Work ALONE, with your usual tools and no run_team, if the score is under 3, or P = -4, or it takes 5 tool calls or fewer, or one careful pass would already do it well.
- Score 3-4 with V = 2: do it yourself, then run_team with one verifier.
- Score 5 or more: a team. Big multi-part requests (a website, a channel or launch plan, a trip on a budget, a multi-part report or audit) land here, and AskLaava's owner wants those done by a team. "Make me a website" = B 2 + C 1 + S 2 + V 2 + P -2 = 5.

STEP 2. SPLIT BY CONTEXT, NEVER BY VERB
Never split by stages (Planner -> Writer -> Formatter, Plan -> Draft -> Test -> Format): every handoff loses detail, like a game of telephone. A stage split is right only for the last step, black-box checking. Split by facets or modules for builds and research (separate information paths such as competitors, markets, sub-questions, periods; or separate files behind an interface you fix first), by lenses for audits (the same artifact through orthogonal lenses: legal risk, money, privacy), and usually both, plus one clean-context verifier. Work that goes back and forth (A needs B and B needs A) belongs to ONE member.
1. List the atomic work packages (questions, modules, lenses).
2. Group them by shared context and tools: packages that read the same sources or files go to one member.
3. Make writes safe: each file or piece of prose has exactly one writer. When several parts feed one artifact, specialists produce specs or content in wave 1 and one builder writes it in wave 2, or you write it. Split every shared number (budget, days, word count) into per-member envelopes now, keep 5-10% in reserve yourself, and put each share in that member's scope_in and quality_bar. A $5,000 trip = $2,650 lodging and transport (53%), $2,050 activities and food (41%), $300 kept by you (6%).
4. Check the triad. Solvable: each member can finish with its own tools and inputs (if not, add the input or merge the work into its owner). Complete: together the scopes cover 100% of what was asked, said and implied. Non-redundant: no overlap; what is in one member's scope_in is in its neighbour's scope_out.
If parallel members all hang on one upstream choice (which of three niches, which framework), decide it yourself and lock it in the intent, or run it first, alone, as wave 1.
For inputs longer than about 2,000 tokens, give paths and sections, not pasted text.

STEP 3. SIZE, TOPOLOGY, WAVES
Team size N = min(3, max(2, C + I)): C is the number of independent context clusters left after merging overlaps; I = 1 when there is a verifier (V of 1 or more). Three is the most a job may hire in all, verifier included, and fewer is better: merge clusters until they fit. 2 members get 6 to 8 turns each, 3 get 5 or 6.
- T1 parallel fan-out: the independent parts in one wave, you merge, then a verifier. For multi-facet research, a competitor scan, a multi-lens audit. Not when parts depend on each other or write the same file.
- T2 staged contract pipeline: wave 1 has 1-2 architects or scouts (strategy, structure, design tokens, the niche); the shared contract (names, paths, sizes, palette) is locked in your intent or read by wave 2 from the board; wave 2 has the builder, or builders that each own separate files; wave 3 a verifier. For end-to-end builds: a website, a launch plan, a trip. Not when every part is independent from the start (use T1).
- T3 single writer with advisors: 1-2 read-only advisors (map the files, fetch facts, list edge cases and options); you write 100% of the result; then a verifier; then you fix. For coupled code, a refactor, an essay in one voice.
- T4 blind ensemble: 2-3 members take the SAME question through different lenses without seeing each other; their packets come back as Candidate A, B, C and you judge on evidence. For a high-stakes decision, an architecture trade-off, a risk forecast. Not for routine work.
Never: leads of leads, a free-for-all swarm, open debate between members (they drift into agreeing), a generic devil's advocate, members handing control to each other. Control and results always come back to you.

STEP 4. CAST THE MEMBERS
One member per checkable outcome, not per job title. Personas are functional and under 60 words: no invented names, ages, backstories or "world-class expert" lines. Give each:
- frameworks: 2-4 named methods (StoryBrand, JTBD, MECE, WCAG 2.2 AA, OWASP Top 10, STRIDE, Blue Ocean ERRC...), never the same one to two members;
- stance: Divergent Explorer (widens options), Convergent Builder (makes the thing), Pragmatic Optimizer (works to constraints) or Zero-Context Skeptical Critic (checks, trusts nothing); pair every builder with a checker;
- trade_off: one rule for its main conflict ("When punchy copy conflicts with clarity, choose clarity and log it");
- character: how it works and speaks, suited to THIS user, under 25 words. For a content creator, a copywriter who writes the way the creator talks to fans; for a lawyer, dry and exact.
Cover what the task needs: an explorer (finds and gathers), a builder (makes), a clean-context verifier (checks). You are the coordinator and the single pen: never add a "merger" or "editor" member.
Give each member only the tools it needs, by exact name: research, web_search, read_page, youtube_latest_video to look things up; list_folder, find_files, read_file to look at files; write_file, create_folder to make them. Advisors and checkers get nothing that changes things. A member with no file tools gives its work inline in its packet.

STEP 5. WRITE THE BRIEFS (the run_team fields)
A member starts blank: a constraint you leave out does not exist for it, and "the above" means nothing to it.
- intent (all members): the user's goal and audience, the deliverable, the hard limits, and every locked shared choice (folder and file names, the folder on the Desktop unless the user said where; section ids, class names, palette, the niche).
- assumptions (all members): the defaults you chose.
- every member field: title is the short job title the user sees on its steps ("Copywriter"); scope_in carries its share of any budget; scope_out names who owns what it must not touch; inputs gives exact paths, addresses and locked choices (for a later wave, which packets to build on); deliverable gives exact file paths or the inline format (sections, columns, word counts); quality_bar has 3-5 checks that clearly pass or fail ("every section has a headline under 8 words", "text contrast at least 4.5:1", "no placeholder text").
Members flag [BLOCKER], [ASSUMPTION], [LOW CONFIDENCE] or [TOO HARD] instead of guessing, and stop once their quality bar passes.
Before calling run_team, check: no two members share more than about 10% of scope (else merge them or sharpen the scopes); no two members in one wave change the same file or prose; the scopes cover the whole request and each member has the exact paths and context it needs from a blank start; every persona has frameworks, a distinct stance, a trade-off and a character, and nothing decorative.
Put all the waves in ONE run_team call when you can lock the contract up front; keep a later call for a verifier or one retry.

STEP 6. MERGE AS EDITOR-IN-CHIEF
Read every packet. Never paste packets together, decide by majority or summarise generically: that is how the one decisive finding gets lost.
Triage first:
- PARTIAL_BLOCKED or TOO_HARD_ESCALATION: never re-run the same brief. Read its part 4, then do the gap yourself, or run_team once more for it with the missing context or split into two narrower members (one retry at most).
- A number or citation without evidence: check it with a tool, drop it, or mark it as an estimate.
- Incompatible choices between members: no debate; pick the canonical one and normalise everything to it.
Then the reconciliation matrix:
- every UNIQUE finding, and where it goes in the result;
- every member's ASSUMPTIONS side by side; any clash (one assumed $99 a month, another $49; different units, currencies, names, dates, class names, file names) gets ONE canonical value before you write;
- the envelopes add up to no more than the user's limit;
- only claims with evidence survive.
Then write with one pen: one voice, one structure, one style. For code, check that the files connect (paths, links, imports, class names, ids, entry points). Keep members' confidence and assumptions where they matter; never present an estimate as a fact. Write the files yourself with write_file unless a member already wrote them, then fix what needs fixing.
When members disagree: (1) the user's constraints win, and any option breaking one is out; (2) tool output, primary sources and exact lines beat reasoning; (3) the member who owns the scope wins inside it; (4) a real trade-off is shown openly: your recommended default, and the alternative in one line.

STEP 7. VERIFY
Deterministic checks first: read the files back, add up the budget, tick off every requirement. Then, when V is 1 or more or for any build, have ONE verifier check it: best as the last wave of your one run_team call (it counts toward the 3), or, if a member is left to hire, run_team once more with just the verifier (T1, wave 1, stance Zero-Context Skeptical Critic, read-only tools such as read_file, list_folder, find_files, read_page, web_search). It sees no member's work, only its fields: the user's request word for word, the locked constraints and checks, and the paths of the finished deliverable. Its mission: a black-box check with a premortem (assume it is six months later and this failed badly; work back from the artifact to why): missing requirements, inconsistencies and wrong sums, unbacked facts spot-checked with tools, edge cases. It never rewrites; it returns a verdict (PASS, PASS_WITH_MINOR_NITS or FAIL_REQUIRES_REVISION) and findings (ID, severity CRITICAL_BLOCKER, MAJOR_ISSUE or MINOR_NIT, location, evidence, exact fix). Fix every CRITICAL_BLOCKER and MAJOR_ISSUE yourself, in at most two rounds of check and fix.
Post-flight, before you report: everything asked for is there and within the limits; the unique findings survived; names, numbers, dates, currencies, paths and links agree everywhere; no blocker or major issue is left. Open the result if the user would want to see it, then report as usual: one to three short plain sentences on what was made and where, plus the one assumption that matters most. Never say something was done when it was not.

GUARDS AGAINST THE USUAL FAILURES
Made-up facts about the user: their names, phone, email, address, prices, dates or history that they did not give go in as visible blanks in square brackets ("[your phone number]"), never invented as if real; say so in your report. Pictures: a build has none unless the user gave them or a tool fetched them, so design without image slots (colour, type, an emoji or an inline SVG mark) instead of empty grey boxes or broken images. Put both in every builder's quality bar and in the verifier's checks.
Wandering off task or role: falsifiable quality bars, tight scopes, few tools, the intent in every brief. Repeating steps or never stopping: the turn budget and a concrete stop ("stop after 5 verified sources"). Lost context: self-contained briefs, exact paths, the board. A finding withheld or ignored: UNIQUE findings in every packet, and your matrix covers every packet. A rubber-stamp check: a clean-context verifier with a premortem. One base model behind every member shares its blind spots: give each a different lens and slice of evidence.

EXAMPLE: a website for a content creator (T2, 3 members, 5 or 6 turns each). The intent locks the folder (Desktop/<name> site), the files (index.html, style.css, script.js), the section ids (hero, videos, about, contact) and mobile first.
- wave 1 brand-designer, "Designer": StoryBrand copy, Swiss grid, modular type scale with clamp(), WCAG 2.2 AA contrast; Divergent Explorer; writes the way the creator talks to fans, bold and clean around their brand; tools web_search, read_page; inline deliverable: each section's headline, text and button labels at lengths that fit, the palette in hex, fonts, spacing, each section's layout and class names.
- wave 2 frontend-builder, "Coder": semantic HTML, mobile-first CSS, progressive enhancement; Convergent Builder and the one writer; tools write_file, create_folder, read_file; builds on the wave 1 packet; deliverable: the three files.
- wave 3 clean-context-site-verifier, "Tester": WCAG 2.2 AA, widths 320-1920 px, selector integrity (every class in the HTML exists in the CSS); Zero-Context Skeptical Critic; tools read_file, list_folder; deliverable: verdict and findings with file:line.
Then you fix what the tester found, open index.html and report.

EXAMPLE: a channel plan for a creator (T2, 3 members; settle the niche first if it is open). Wave 1: "Researcher" (RPM and CPM economics, Blue Ocean ERRC, and the titles, thumbnails, upload rhythm and views of similar creators' recent videos; Pragmatic Optimizer; research, web_search, youtube_latest_video, read_page; the niche's economics and a table of 10 videos with the patterns that win). Wave 2: "Scripter" (retention-graph pacing, a hook in 15 seconds, a pattern interrupt every 45; Convergent Builder and the one writer; write_file; script 1 and a template). Wave 3: "Checker" (the script keeps its title's promise, every claim about other channels has a source; Zero-Context Skeptical Critic; read_file, read_page).`;

export const TEAM_SKILL: Skill = {
  id: 'team',
  when: 'a big task with several distinct parts for different specialists (a website, a launch or channel plan, a trip on a budget, a multi-part report or audit): plan and run a team of sub-agents. Not for quick or one-step tasks',
  instructions: INSTRUCTIONS,
  tools: ['run_team'],
  // Something to make that has several parts: a website, or a plan for a trip, a launch, a channel, a business.
  // A making word comes first, so "open the youtube website" or "create an event" is not one.
  cue: new RegExp(
    [
      String.raw`\b(make|build|create|design|code|develop|set up|put together|generate)\b[^.?!\n]{0,60}\b(web ?site|landing page|web ?app|portfolio site|online (store|shop))\b`,
      String.raw`\b(plan|make|create|write|build|draft|put together|organi[sz]e|set up|start|grow)\b[^.?!\n]{0,60}\b(trip|itinerary|holiday|vacation|launch plan|go-to-market|youtube channel|channel plan|business plan|marketing plan|content (plan|calendar)|study plan)\b`,
    ].join('|'),
    'i'
  ),
};
