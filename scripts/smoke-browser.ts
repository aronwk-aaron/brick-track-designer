// The browser the smoke tests (browser-smoke, touch-smoke) run in, and why it died when it does. "Target crashed" is all
// Playwright says of a tab that's gone: so the browser's own output is kept in a file while the test runs, with a reading
// of the memory each second, and the last of both printed when a tab crashes, the browser goes away, or the script is
// stopped by its time limit. Nothing is printed otherwise.
import { mkdtempSync, readFileSync, readdirSync, rmSync, statfsSync } from 'node:fs';
import { constants, tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Browser } from 'playwright-core';

// (Playwright has the browser's output, and how its process ended, in its own debug log only: sent to a file, set before it's loaded)
const dir = mkdtempSync(join(tmpdir(), 'btd-smoke-')), log = join(dir, 'browser.log');
process.on('exit', () => rmSync(dir, { recursive: true, force: true }));
process.env.DEBUG = 'pw:browser'; process.env.DEBUG_FILE = log;
const { chromium } = await import('playwright-core');

// (a runner has no D-Bus, and Chrome says so dozens of times: left out)
const output = () => { try { return readFileSync(log, 'utf8').trimEnd().split('\n').filter((l) => !/:dbus\//.test(l)); } catch { return []; } };
/** An exit code, with the signal it stands for (128 and the signal's number: 133 is SIGTRAP, Chrome stopping itself). */
const code = (n: number) => { const sig = Object.entries(constants.signals).find(([, v]) => v === n - 128)?.[0]; return sig ? `${n} (${sig})` : `${n}`; };
const mb = (bytes: number) => `${Math.round(bytes / 2 ** 20)} MB`;
const room = (path: string) => { const s = statfsSync(path); return `${path} ${mb(s.bavail * s.bsize)} free of ${mb(s.blocks * s.bsize)}`; };

/** What the browser's processes (one process group, its first process's) and the machine have in use now, from /proc. */
function memory(group: number) {
  const tabs: string[] = []; let all = 0;
  for (const p of readdirSync('/proc')) {
    if (!/^\d+$/.test(p)) continue;
    try {
      // (after the name in brackets: state, parent, group, …, and the pages in memory 22nd)
      const stat = readFileSync(`/proc/${p}/stat`, 'utf8'), f = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
      if (Number(f[2]) !== group) continue;
      const rss = Number(f[21]) * 4096; all += rss;
      if (readFileSync(`/proc/${p}/cmdline`, 'utf8').includes('--type=renderer')) tabs.push(mb(rss));
    } catch { /* (ended meanwhile) */ }
  }
  const info = readFileSync('/proc/meminfo', 'utf8'), kb = (k: string) => Number(new RegExp(`${k}:\\s+(\\d+)`).exec(info)?.[1]) * 1024;
  return `tabs ${tabs.join(' + ') || 'none'}, whole browser ${mb(all)}; machine ${mb(kb('MemAvailable'))} free of ${mb(kb('MemTotal'))}; ${room('/dev/shm')}; ${room(tmpdir())}`;
}

let step = () => 'starting', failed: string[] = [], timer: NodeJS.Timeout | undefined, telling: Promise<void> | undefined;
let where: string | undefined, told = false, closing = false;
const causes: string[] = [], readings: string[] = [];

/** Prints what is known of the browser, once. */
export function tellBrowser() {
  if (told) return;
  told = true; clearInterval(timer);
  where ??= step();
  const last = output(), end = /<process did exit: (.*)>/.exec(last.join('\n'))?.[1];
  if (end) causes.push(`its process ended: ${end}`);
  // (first of the fails: the error's text is cut off at its end)
  if (causes.length) failed.unshift(`${where}: ${causes.join('; ')}`);
  console.error([`--- the browser (at: ${where}): ${causes.join('; ') || 'no crash seen'}`, '--- memory, the last readings:', ...readings, '--- its own output, the last of it:', ...last.slice(-80), '--- (end)'].join('\n'));
}
/** Tells it in a second, when the browser's last words are in. */
function tellSoon(cause?: string) {
  if (cause) causes.push(cause);
  where ??= step(); clearInterval(timer);
  telling ??= new Promise<void>((r) => setTimeout(r, 1000)).then(tellBrowser);
}

/** The browser started, and watched: `at` says the step the test is at; a crash is added to `fails`. */
export async function launchBrowser(executablePath: string | undefined, at: () => string, fails: string[]): Promise<Browser> {
  step = at; failed = fails;
  const browser = await chromium.launch({ executablePath, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--enable-logging=stderr'] });
  browser.on('disconnected', () => { if (!closing) tellSoon('the browser went away'); });
  browser.on('context', (c) => c.on('page', (p) => p.on('crash', () => tellSoon('a tab crashed'))));
  // (how the tab's process ended: only the browser's own session is told)
  const cdp = await browser.newBrowserCDPSession();
  cdp.on('Target.targetCrashed', (e) => tellSoon(`a tab's process ended: ${e.status}, code ${code(e.errorCode)}`));
  await cdp.send('Target.setDiscoverTargets', { discover: true });
  const pid = Number(/<launched> pid=(\d+)/.exec(output().join('\n'))?.[1]);
  timer = setInterval(() => { try { readings.push(`${new Date().toISOString()} at ${at()}: ${memory(pid)}`); if (readings.length > 5) readings.shift(); } catch { /* (no /proc: not Linux) */ } }, 1000);
  return browser;
}

/** The browser closed at the test's end; `err`, what stopped the test, if anything did. What there is to tell is told first. */
export async function closeBrowser(browser: Browser, err?: unknown) {
  if (err instanceof Error && /crashed|has been closed|disconnected/i.test(err.message)) tellSoon();
  await telling;
  closing = true; clearInterval(timer);
  await browser.close();
}
