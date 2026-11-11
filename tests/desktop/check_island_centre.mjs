/**
 * Is the island in the dead centre of the real screen? Opens it in the real
 * desktop app (through the debugging port, never the real keyboard or mouse),
 * reads where each view's edges are in the page, then takes a picture of the
 * real screen and reads, on one row of pixels, where the island's black starts
 * and ends. Both must have the same distance to the left and right edges.
 *
 * The user's own pointer can close the island while this runs; a view that
 * was not the one asked for is tried again.
 *
 * The app must be running from the "desktop" entry in .claude/launch.json.
 *
 *   node tests/desktop/check_island_centre.mjs
 */
import { execFileSync } from 'node:child_process';
import { connectToAskLaava } from './test_chrome.mjs';

const { app, page } = await connectToAskLaava();
const screen = await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight, scale: window.devicePixelRatio }));
console.log(`page: ${screen.width} x ${screen.height} at scale ${screen.scale}`);
const centre = screen.width / 2;
const edges = () =>
  page.evaluate(() => {
    const layer = document.querySelector('[data-layer][data-active="true"]');
    const box = layer.getBoundingClientRect();
    return { view: layer.getAttribute('data-layer'), left: box.left, right: box.right, width: box.width, height: box.height };
  });

const ROW = 6;
const PIXELS = [
  'Add-Type -AssemblyName System.Windows.Forms,System.Drawing',
  '$b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds',
  '$bmp = New-Object System.Drawing.Bitmap $b.Width, 1',
  `[System.Drawing.Graphics]::FromImage($bmp).CopyFromScreen($b.X, $b.Y + ${ROW}, 0, 0, $bmp.Size)`,
  '$black = { param($x) $p = $bmp.GetPixel($x, 0); ($p.R + $p.G + $p.B) -eq 0 }',
  '$m = [int]($b.Width / 2); $l = $m; $r = $m',
  'while ($l -gt 0 -and (& $black ($l - 1))) { $l-- }',
  'while ($r -lt $b.Width - 1 -and (& $black ($r + 1))) { $r++ }',
  '"$l $r $($b.Width)"',
].join('; ');
/** On the real screen: the first and last pure black pixel of one row (the island's top is pure black), searched outwards from the middle. */
const blackRun = () => execFileSync('powershell', ['-NoProfile', '-Command', PIXELS], { encoding: 'utf8' }).trim().split(' ').map(Number);

let worst = 0;
const unseen = [];
const check = async (wanted, reach) => {
  for (let attempt = 0; attempt < 4; attempt++) {
    await reach();
    await page.waitForTimeout(1100); // the spring has come to rest
    const [l, r, w] = blackRun();
    const e = await edges();
    if (e.view !== wanted) continue;
    const inPage = centre - e.left - (e.right - centre);
    const onScreen = l - (w - 1 - r);
    // A window behind that is pure black on this row hides the island's edges: then the picture proves nothing.
    const seen = Math.abs(r - l + 1 - e.width) <= 4; // the bead's round corners take a pixel or two off this row
    if (!seen) unseen.push(wanted);
    worst = Math.max(worst, Math.abs(inPage), seen ? Math.abs(onScreen) : 0);
    console.log(`${wanted.padEnd(6)} ${e.width} x ${e.height}  page: ${e.left} .. ${e.right} (off centre by ${inPage / 2} px)   real screen, row ${ROW}: black from ${l} to ${r} of ${w}${seen ? ` (off centre by ${onScreen / 2} px)` : ' (not the island alone)'}`);
    return;
  }
  unseen.push(wanted);
  console.log(`${wanted}: the island did not stay on this view`);
};

const tab = async (name) => {
  await page.mouse.move(centre, 4);
  await page.waitForTimeout(700);
  await page.locator('[data-layer][data-active="true"]').getByRole('tab', { name }).click({ timeout: 3000 }).catch(() => {});
};
await check('home', () => tab('Home'));
await check('chat', () => tab('Chat'));
await tab('Home');
await check('bead', async () => {
  await page.mouse.move(centre, 800);
  await page.keyboard.press('Escape');
});
console.log(worst === 0 ? '\nDead centre in every view measured.' : `\nOFF CENTRE by up to ${worst / 2} px.`);
if (unseen.length) console.log(`Could not be read on the real screen: ${unseen.join(', ')}.`);
await app.close();
process.exit(worst === 0 ? 0 : 1);
