// The Calibrate dialog (calibrate.ts says what's in it): print the test pieces, then, often hours later, pick the value
// that fit best on each row. It opens again at the step it was left at. The pieces are built in a worker of their own,
// so the design being worked on isn't touched.
import { BuildRunner, type WorkerPort } from './buildrun';
import { atEnds, FINE_STEP, firstSet, type Fits, nextSet, readFits, readTestSet, testDesign, testRows, type TestSet } from './calibrate';
import { type Download, stlDownload, threeMfDownload } from './exports';
import type { Piece } from './build';
import { OPTION_DEFAULTS, type PieceOptions } from './design';

const FITS = 'btd-my-fits', PRINTED = 'btd-calibrate';
const read = (k: string): unknown => { try { return JSON.parse(localStorage.getItem(k) ?? 'null'); } catch { return null; } };
const write = (k: string, v: unknown) => { try { if (v === undefined) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage off: fine */ } };
/** The fits found for this printer, kept in this browser. */
export const myFits = (): Fits => readFits(read(FITS));

export interface CalibrateDeps {
  options: () => Partial<PieceOptions>;
  /** the picked fits, set in the open design (one undo step) */
  apply: (f: Fits) => void;
  save: (d: Download) => void;
  spawn: () => WorkerPort;
}
export function calibrateDialog(dlg: HTMLDialogElement, deps: CalibrateDeps): { open: () => void } {
  const body = dlg.querySelector<HTMLElement>('.body')!;
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '', cls = '') => { const e = document.createElement(tag); if (text) e.textContent = text; if (cls) e.className = cls; return e; };
  const button = (text: string, on: () => void, cls = '') => { const b = el('button', text, cls); b.type = 'button'; b.addEventListener('click', on); return b; };
  let set: TestSet = firstSet(), runner: BuildRunner | undefined;
  const stop = () => { runner?.stop(); runner = undefined; };
  dlg.addEventListener('close', stop);
  dlg.querySelector('.close')!.addEventListener('click', () => dlg.close());

  /** Build the pieces, then give them out; the buttons wait meanwhile. */
  function make(kind: 'stl' | '3mf', buttons: HTMLButtonElement[], status: HTMLElement) {
    const d = testDesign(set, deps.options()), o = { ...OPTION_DEFAULTS, ...d.options };
    stop();
    const done = (text: string) => { buttons.forEach((b) => { b.disabled = false; }); status.textContent = text; };
    buttons.forEach((b) => { b.disabled = true; }); status.textContent = 'Making the test pieces…';
    runner = new BuildRunner({ spawn: deps.spawn, message: (m) => {
      if (m.error) { done(`The test pieces couldn't be made: ${m.error}`); return; }
      if (!m.pieces) return;
      const pieces = m.pieces as Piece[], f = kind === 'stl' ? stlDownload(pieces, d.name!, d.kit) : threeMfDownload(pieces, d.name!, [o.printBedX, o.printBedY]);
      runner = undefined;
      if (f) deps.save(f);
      // (what's being printed, kept: the picking is of these values)
      write(PRINTED, set);
      done(`Downloaded ${f?.name ?? ''}. Come back here when it's printed: Calibrate opens at the next step.`);
    } });
    runner.request(d, false);
  }

  function printStep() {
    body.replaceChildren();
    const fine = set.step < firstSet().step;
    body.append(el('p', set.axles ? 'Print seven small coupons and one bar, with the plastic and settings you use for track. It takes about 25 g and an hour or two.'
      : `Print seven small coupons${fine ? `, ${set.step} mm apart,` : ''} around the values you picked. It takes about 20 g and an hour.`));
    body.append(el('p', 'Lay every piece as it comes, with no supports or brim. You\'ll need a LEGO baseplate and a plate or brick' + (set.axles ? ', and an axle.' : '.')));
    const status = el('p', '', 'status'); status.setAttribute('role', 'status');
    const row = el('div', '', 'row'), bs: HTMLButtonElement[] = [];
    bs.push(button('Download 3MF', () => make('3mf', bs, status), 'primary'), button('Download STL', () => make('stl', bs, status)));
    row.append(...bs);
    body.append(row, status, button('I\'ve printed it: pick what fits', () => { stop(); write(PRINTED, set); pickStep(); }));
  }

  function pickStep() {
    body.replaceChildren(el('p', 'On each row, pick the value marked on the piece that fits best. Leave a row empty to keep the value you have.'));
    const picked: Fits = {}, use = button('Use these values', () => { deps.apply(picked); write(FITS, { ...myFits(), ...picked }); write(PRINTED, undefined); doneStep(picked); }, 'primary');
    use.disabled = true;
    for (const r of testRows(set)) {
      const f = el('fieldset'), nums = el('div', '', 'nums');
      f.append(el('legend', r.title), el('small', r.how), nums);
      r.values.forEach(({ v, mark }) => {
        const l = el('label'), i = el('input'); i.type = 'radio'; i.name = `cal-${r.key}`; i.value = String(v);
        i.addEventListener('change', () => { picked[r.key] = v; use.disabled = false; });
        l.append(i, el('span', mark)); nums.append(l);
      });
      const ends = el('div', '', 'ends'); ends.append(el('span', 'loosest'), el('span', 'tightest')); f.append(ends);
      body.append(f);
    }
    const row = el('div', '', 'row');
    row.append(use, button('Back to printing', () => { write(PRINTED, undefined); printStep(); }));
    body.append(el('p', 'Sets them in this design and in new designs you start in this browser. Designs you\'ve already saved keep their own.'), row);
  }

  function doneStep(picked: Fits) {
    const ends = atEnds(set, picked), next = nextSet(set, picked), coupons = ends.filter((r) => r.key !== 'axleFit');
    body.replaceChildren(el('p', 'Done. This design now uses the values you picked, and new designs will start with them.'));
    if (coupons.length) body.append(el('p', `The best fit for ${coupons.map((r) => r.title.toLowerCase()).join(' and ')} was the last one in its row, so an even better one may lie past it. Print another set around what you picked.`));
    if (ends.some((r) => r.key === 'axleFit')) body.append(el('p', 'The loosest axle hole was the best. If it was still tight, set Axle hole fit higher in Settings › Fits.'));
    const row = el('div', '', 'row'), again = coupons.length > 0, finer = !again && set.step > FINE_STEP && (picked.studFit !== undefined || picked.antistudFit !== undefined);
    if (finer) body.append(el('p', `For a closer match, print a second set in steps of ${FINE_STEP} mm.`));
    if (again || finer) row.append(button(again ? 'Print another set' : 'Print a finer set', () => { set = next; printStep(); }, again ? 'primary' : ''));
    row.append(button('Close', () => dlg.close())); body.append(row);
  }

  return { open: () => {
    const was = readTestSet(read(PRINTED));
    set = was ?? firstSet();
    if (was) pickStep(); else printStep();
    if (!dlg.open) dlg.showModal();
  } };
}
