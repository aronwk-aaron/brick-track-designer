// The editor: routes on the left (in studs and degrees), the plan view and the
// 3D piece on the right, rebuilt in a worker as you edit.
import { forFingers } from './hints';
import * as THREE from 'three';
import wasmUrl from 'manifold-3d/manifold.wasm?url';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { ModelView } from './modelview';
import { BANK_MAX, MONO_BANK_MAX, type BankRamps, type Design, type DRoute, type DSeg, OPTION_DEFAULTS, type PieceOptions, RAIL_DEFAULTS, TEMPLATES, type Trackwork, endOf, freeName, isMono, readDesign, routeGaugeStuds, setSystem, toRoutes } from './design';
import { ISSUE_R, TrackCanvas, type OverlayItem, dialogOpen, eachLever, leverSide, leverSlides, typingIn } from './canvas';
import { describe } from './planner';
import { BRICKTRACKS_COLOR, gradeOf, LEGO_COLOR, type LegoPart, legoParts, type Piece } from './build';
import { moveOf, nextPlace, setRoutes, throwSets, type ThrowSet } from './throwview';
import { mirroredTable, movedTable, TABLE_COLORS, type Table, tableAt, tableMiddle, tableOutline, turnedTable } from './tables';
import { zip } from '../geom/zip';
import { layoutParts } from './layoutparts';
import { freeStart, type LaidFrom, PALETTE, partDesign, placePart } from './palette';
import { BuildRunner, dropsBuild, planOnlyFor, type WorkerPort } from './buildrun';
import { History, loadHistory, saveHistory } from './history';
import { fileBase as fileBaseOf, partsDownload, plainKind, printedKinds, sliceDownload, stlDownload, threeMfDownload, turnedText } from './exports';
import { clamp, LIMITS, radiusRange, type Range, rangeText } from './limits';
import { dualEndMismatches, mirrorRoute, reseatOnDual, reversedRoute } from './routeedits';
import { TabStore, unsaved } from './session';
import { addCircle, cleanPieces, cleanRadius, defaultPieces, pieceFit, piecesText, PIECES } from './circle';
import { APP_VERSION, type BuiltEntry, pngBytes, pushBuilt, readBuilt, readReportZip, type Report, reportName, type ReportInput, reportZip } from './report';
import { isZip } from '../geom/unzip';
import { COMMON_RADII } from './guides';
import { lockedWhy, setLocked } from './lock';
import { addTemplate, openEnds } from './addtemplate';
import { withFits } from './calibrate';
import { calibrateDialog, myFits } from './calibrateui';
import { cardSections, moreGroups, type SectionId } from './cardsections';
import { designOptions, hasPartOwn, ignoredOwn, inForce, liveOwn, partGroups, TOE_STUB } from './overrides';
import { BED_KEYS, isRouteKey, MORE_KEYS, OWN_CHECKS, OWN_LABELS, OWN_RANGES, OWN_SCALE, OWN_TEXT_MAX, OWN_TEXTS, OWN_UNSET, PART_KEYS, type RouteKey } from './routeown';
import { accepted, pruneAccept, renameAccept, setAccept } from './accept';
import { curvedAt, followShared, followSleeperEdits, pruneShared, renameShared, setShared, sharedOf, type SleeperEdit, sleeperEditText, SLEEPER_LONG, SLEEPER_MOVE, SPAN_MAX } from './sleeperedits';
import { type FreeItem, freeProblem, RAIL_MAX, RAIL_MIN, SLEEPER_LEN } from './freeparts';
import { carryCutJoints, connKind, endKindOf, squareBlocked, type EndKind, jointDefault, JOINT_NAMES, JOINT_TIPS, type JointKind, keepJoints, moveJoint, pegDefault, setCutJoint, setEndKind } from './connectors';
import { LABEL_CAP, LABEL_TEXT_MAX, labelsOff, labelTextOf, nextLabelId } from './labelitems';
import { EDGE_DEFAULT, EDGE_RANGE, edgeBuffers, edgeNow, edgeOwn, edgeShapeBlocked, edgeShapeNow, edgeStretch, resetEdge, setEdge, setEdgeShape } from './ballastedges';
import { APP_AREA_WHY, AREA_NEW, AREA_SIDE, appAreaBox, areaProblem, nextAreaId } from './studsoff';
import { cleanRailEdits, cutOutOfPiece, type PiecePut, railPieces, resetRailSide, setRailPiece, FLANGEWAY_MIN, followRailEdits, GAP_DEF, GAP_MAX, GAP_MIN, GAP_RADIUS_MIN, GUARD_GAP_MAX, GUARD_GAP_MIN, moveRailEdit, RAIL_RUN_MIN, railEditAt, type RailEdits, type RailGap, railProblem, type RailSide, withRailEdit } from './railedits';
import { boxable, byHandNote, type PickId, designByHandNote, EXPERT_SECTIONS, isPick, itemLabel, itemsLabel, jointsOf, jointWhere, PICK_CHIPS, PICKS, sleeperEditAt, sleeperEditOf } from './items';
import { expandStretches, followStretches, liveStretches, lostStretches, type Stretch, STRETCH_KEYS, STRETCH_MIN, stretchProblem } from './stretches';
import { designOfSelection, listMine, saveMine, type StorageLike } from './mytemplates';
import { openMineStore } from './minestore';
import { parallelRoute } from './parallelroute';
import { mergeProblem, mergeRoutes, nearestAlong, splitRoute } from './splitmerge';
import { jointsOn } from './handcuts';
import { type CutPath, movedPath, PATH_JOINTS, type PathJoint, pathTracks, type PlacedRoute, sharedMove } from './cutpaths';
import { addCut, alongAfter, cleanCuts, clearCuts, CUT_MIN, cutLength, cutProblem, followCuts, lostCuts, setCut } from './routecuts';
import { initTemplateBrowser } from './templatebrowser';
import { carryChange, type Joint, jointNames, pruneApart, renameApart, setApart, tidyExpert } from './connections';
import { type CopiedEdit, copyEdits, followTrackwork, isEdit, leftOver, mirrorAnchors, pasteEdits, reconcileTrackwork, renameAnchors } from './twfollow';
import { type OptChoice, optionForm, type OptCtx, type OptField } from './settings';
import { designFacts, groupFields, groupView, type GroupView, isChanged, resetFields, type Row as OptRow, TABS, whereSet } from './settingsgroups';
import { touchTips } from './tips';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
/** What the panel down the right shows: the tracks, a tab of the settings, the pieces, the tables; undefined: it's shut. */
type Side = string | undefined;
let side: Side, lastSet = 'track';
const routesEl = $('routes'), infoEl = $('info'), errEl = $('error');
const STORE = 'btd-design';

// ---------- the document ----------
// (a new design starts with this printer's fits, if they've been found: calibrate.ts)
let design: Design = load() ?? withFits(myFits(), { version: 1, gaugeStuds: 4, routes: [] });
// Undo history: designs as JSON, the current one last (history.ts).
// (kept in the browser beside the design, so a reload doesn't lose it: only if it's the history of the design stored)
const history = (() => { try { return loadHistory(localStorage, localStorage.getItem(STORE)); } catch { return undefined; } })() ?? new History(JSON.stringify(design));
let historyTimer: number | undefined;
/** The history kept now (and not again till the design next changes). */
function keepHistory() {
  clearTimeout(historyTimer); historyTimer = undefined;
  try { if (tabs.mayWrite) saveHistory(localStorage, history); } catch { /* storage off: fine */ }
}
addEventListener('pagehide', () => { if (historyTimer !== undefined) keepHistory(); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && historyTimer !== undefined) keepHistory(); });

function load(): Design | undefined {
  try { const s = localStorage.getItem(STORE); return s ? readDesign(JSON.parse(s)) : undefined; } catch { return undefined; }
}
// (another tab's newer design, not chosen between yet: this one doesn't write over it; session.ts)
const tabs = new TabStore((() => { try { return localStorage.getItem(STORE); } catch { return null; } })());
function save() {
  if (!tabs.mayWrite) return;
  try { const j = JSON.stringify(design); localStorage.setItem(STORE, j); tabs.wrote(j); } catch { /* storage off: fine */ }
  // (the history after it, once things are quiet: it's a lot of text to write on each step of a drag)
  clearTimeout(historyTimer); historyTimer = window.setTimeout(keepHistory, 800);
}
/** The design as it is now is in a file (saved, opened) or a template's own: replacing it loses nothing till it's changed. */
const CLEAN = 'btd-clean';
function markClean() { try { localStorage.setItem(CLEAN, JSON.stringify(design)); } catch { /* fine */ } }
const hasUnsaved = () => { let clean: string | null = null; try { clean = localStorage.getItem(CLEAN); } catch { /* fine */ } return unsaved(JSON.stringify(design), clean); };
/** Ask, in a dialog over the page: resolves true for yes (Esc, or a click outside: no). */
function ask(text: string, yes: string, no: string): Promise<boolean> {
  const dlg = $<HTMLDialogElement>('ask-dlg');
  $('ask-text').textContent = text; $('ask-yes').textContent = yes; $('ask-no').textContent = no;
  return new Promise((resolve) => {
    const done = (v: boolean) => { dlg.removeEventListener('close', onClose); $('ask-yes').onclick = $('ask-no').onclick = null; if (dlg.open) dlg.close(); resolve(v); };
    const onClose = () => done(false);
    dlg.addEventListener('close', onClose);
    $('ask-yes').onclick = () => done(true); $('ask-no').onclick = () => done(false);
    dlg.showModal(); $('ask-no').focus();
  });
}
/** Before a template or a file takes the design's place: asked, if it has changes that are in no file. */
const mayReplace = async () => !hasUnsaved() || ask('Replace the design on the plan? It has changes that aren\'t saved to a file. (Undo brings it back, until the page is closed or reloaded.)', 'Replace it', 'Keep it');

// ---------- the keyboard's focus, kept as a form is drawn again ----------
// (the forms are drawn again whole when the design changes: the control with the focus was thrown away with the rest,
// and the next key pressed was a shortcut on the plan: M mirrored the selection, Delete removed it)
const FOCUSABLE = 'input, select, textarea, button, summary';
/** What a control is, as near as its form says: its kind, its label (or its own text) and its tip. */
const controlSig = (el: HTMLElement) => `${el.tagName}|${el.closest('label')?.querySelector('span')?.textContent ?? el.textContent ?? ''}|${el.title}`;
/** Draw a form again without the focus falling out of it: the control that had it (the same one of its kind and label, counted from the top) has it again. */
function keepingFocus(box: HTMLElement, draw: () => void) {
  const a = document.activeElement as HTMLElement | null;
  if (!a || !box.contains(a)) { draw(); return; }
  const sig = controlSig(a), those = () => [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => controlSig(el) === sig);
  const nth = those().indexOf(a);
  draw();
  const el = those()[nth];
  if (el && !(el as HTMLInputElement).disabled) el.focus({ preventScroll: true });
}
/** A number or a text being typed, not taken yet (Enter, or leaving the field): its form isn't drawn again under it (a build coming back did), but once it's taken. */
let typing: HTMLElement | undefined;
const drawWhenTyped = new Set<() => void>();
const midEdit = (box: HTMLElement) => !!typing && typing.isConnected && box.contains(typing);
{
  const typed = (e: Event) => {
    if (e.target !== typing) return;
    typing = undefined;
    if (drawWhenTyped.size) setTimeout(() => { const fs = [...drawWhenTyped]; drawWhenTyped.clear(); for (const f of fs) f(); });
  };
  addEventListener('input', (e) => { const t = e.target; if ((t instanceof HTMLInputElement && (t.type === 'number' || t.type === 'text')) || t instanceof HTMLTextAreaElement) typing = t; }, true);
  addEventListener('change', typed, true); addEventListener('focusout', typed, true);
}
/** Draw a form again once the focus has moved on: a field's change is taken as Tab leaves it, and drawn again at once, the field Tab was going to was gone. */
const soon = (f: () => void) => { setTimeout(f); };

// ---------- the form ----------
/** A number field. range: what it takes (its tip says so; a number outside it is held to it, and shown as kept). */
const num = (v: number, set: (n: number) => void, step = 1, label = '', range?: Range) => {
  const i = document.createElement('input');
  i.type = 'number'; i.step = String(step); i.value = String(Math.round(v * 1000) / 1000); i.title = label; // (shown to 3 places: the full value's kept till it's changed)
  if (range) { i.min = String(range[0]); i.max = String(range[1]); i.title = [label, rangeText(range)].filter(Boolean).join(' '); }
  i.addEventListener('change', () => {
    let n = Number(i.value);
    if (!Number.isFinite(n)) return;
    if (range && n !== clamp(n, range)) { n = clamp(n, range); i.value = String(n); }
    set(n); changed();
  });
  return i;
};
/** A small line under fields saying what they take. */
/** A touch screen (the words for a finger, not a mouse). */
const finger = () => matchMedia('(pointer: coarse)').matches;
const rangeNote = (text: string) => { const n = document.createElement('small'); n.className = 'desc'; n.style.color = 'var(--muted)'; n.textContent = text; return n; };
const btn = (text: string, fn: () => void, title = '') => {
  const b = document.createElement('button'); b.type = 'button'; b.textContent = text; b.title = title;
  b.addEventListener('click', () => { fn(); changed(true); });
  return b;
};
const field = (label: string, ...els: HTMLElement[]) => {
  const d = document.createElement('label'); d.className = 'field';
  const s = document.createElement('span'); s.textContent = label; d.append(s, ...els);
  for (const e of els) if (e instanceof HTMLInputElement && e.type === 'number') stepped(e, d);
  return d;
};
let fieldIds = 0;
/** − and + beside a number (a step each, kept to its range; the box still takes any number). lab: its label, which then names the box alone (a press on the label's text pressed −, its first button). */
function stepped(inp: HTMLInputElement, lab?: HTMLLabelElement) {
  if (lab) { inp.id ||= `n${++fieldIds}`; lab.htmlFor = inp.id; }
  const wrap = document.createElement('span'); wrap.className = 'stepper';
  const go = (dir: 1 | -1) => {
    if (inp.disabled) return;
    const step = Number(inp.step) || 1, lo = inp.min === '' ? -Infinity : Number(inp.min), hi = inp.max === '' ? Infinity : Number(inp.max);
    // (an empty box: from what it says it is then, its placeholder)
    const at = Number(inp.value === '' ? inp.placeholder : inp.value) || 0;
    inp.value = String(+Math.min(hi, Math.max(lo, Math.round((at + dir * step) / step) * step)).toFixed(4)); inp.dispatchEvent(new Event('input', { bubbles: true })); inp.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const b = (t: string, dir: 1 | -1, what: string) => { const x = document.createElement('button'); x.type = 'button'; x.className = 'step'; x.textContent = t; x.title = what; x.tabIndex = -1; x.setAttribute('aria-label', `${what}: ${lab?.querySelector('span')?.textContent ?? inp.getAttribute('aria-label') ?? ''}`); x.addEventListener('click', (e) => { e.preventDefault(); go(dir); }); return x; };
  inp.replaceWith(wrap); wrap.append(b('−', -1, 'Less'), inp, b('+', 1, 'More'));
}

/**
 * Route i changed on its card (its place, a piece of its shape): the tracks joined to it go with it, as when it's
 * dragged on the plan (connections.ts carryChange); a joint that opens (a loop can't stay closed) is said.
 */
function carrying(i: number, f: () => void) {
  const before: Design = { ...design, routes: design.routes.map((r) => ({ ...r, segs: structuredClone(r.segs) })) };
  f();
  const open = carryChange(before, design, i, canvas.loopOpens);
  if (open.length) canvas.say(`Opened the joint between ${jointNames(design, open)}`);
}
function segRow(r: DRoute, k: number, i: number): HTMLElement {
  const sg = r.segs[k], row = document.createElement('div'); row.className = 'seg';
  const what = sg.kind === 'straight' ? 'straight' : 'curve';
  // (a header row: which one it is, its Flip (a curve) and its remove button, at the top right)
  const head = document.createElement('div'); head.className = 'seghead';
  const lab = document.createElement('b'); lab.textContent = `${k + 1} · ${what === 'straight' ? 'Straight' : 'Curve'}`;
  const acts = document.createElement('div'); acts.className = 'segacts';
  if (sg.kind === 'curve') acts.append(btn('Flip', () => carrying(i, () => { sg.angle = -sg.angle; }), 'Turn this curve the other way (left becomes right); the track after it follows'));
  const rm = btn('✕', () => carrying(i, () => { r.segs.splice(k, 1); }), '');
  const why = lockedWhy(design, [i]);
  rm.className = 'segrm'; rm.setAttribute('aria-label', `Remove this ${what}`);
  rm.title = why ? `${why}` : r.segs.length === 1 ? `Remove this ${what} (the route is left empty)` : `Remove this ${what}`;
  rm.disabled = !!why;
  acts.append(rm); head.append(lab, acts); row.append(head);
  if (sg.kind === 'straight') row.append(field('Straight, studs', num(sg.studs, (n) => { carrying(i, () => { sg.studs = n; }); soon(render); }, 1, 'Length in studs.', LIMITS.straight)));
  else row.append(field('Radius, studs', num(sg.radius, (n) => { carrying(i, () => { (sg as Extract<DSeg, { kind: 'curve' }>).radius = n; }); soon(render); }, 8, isMono(r) ? 'Radius in studs (LEGO\'s monorail curves are R22).' : 'Radius in studs (the usual curves run 24 + 8k).', radiusRange(r))),
    field('Angle ° (+ left)', num(sg.angle, (n) => { carrying(i, () => { (sg as Extract<DSeg, { kind: 'curve' }>).angle = n; }); soon(render); }, 0.5, 'How far it turns, degrees: + left, - right. A whole turn at most: add another curve to go on.', LIMITS.angle)));
  row.append(...bankFields(sg, isMono(r)));
  return row;
}

type Choice = { v: string; t: string; tip: string; con?: string };
const LEFT_OUT = 'Left out within a sleeper length of another track (switches, crossings, a track close alongside).';
/** A route card's bridge guard rails and dual gauge (straight.scad's guard_* and dual_* settings): off by default, always shown, greyed out with the reason when they don't apply. */
function extraRailFields(r: DRoute, body: HTMLElement, which: 'guard' | 'dual') {
  const d = { ...RAIL_DEFAULTS, ...Object.fromEntries(Object.entries(r).filter(([, v]) => v !== undefined)) } as typeof RAIL_DEFAULTS & DRoute;
  const opt = (off: string | undefined) => {
    const wrap = document.createElement('div'); body.append(wrap);
    const note = (txt: string, color = 'var(--muted)', bold = false) => {
      const n = document.createElement('small'); n.className = 'desc'; n.style.color = color; if (bold) n.style.fontWeight = '600'; n.textContent = txt; wrap.append(n);
    };
    const end = () => { if (off) { note(`Locked: ${off}.`, 'var(--warn)', true); for (const el of wrap.querySelectorAll<HTMLElement>('.field span, small.desc')) if (!el.textContent?.startsWith('Locked')) el.style.opacity = '0.5'; } };
    return { wrap, note, end };
  };
  const pick = (label: string, cur: string, def: string, choices: Choice[], set: (v: string) => void, off?: string, help?: string) => {
    const { wrap, note, end } = opt(off);
    const sel = document.createElement('select'); sel.disabled = !!off;
    for (const ch of choices) { const op = new Option(`${ch.t}${ch.v === def ? ' (default)' : ''}`, ch.v); op.title = [ch.tip, ch.con && `Drawback: ${ch.con}`].filter(Boolean).join(' '); sel.append(op); }
    sel.value = cur;
    sel.addEventListener('change', () => { set(sel.value); changed(true); });
    const f = field(label, sel); f.classList.add('stack'); wrap.append(f);
    const ch = choices.find((c) => c.v === cur);
    if (ch?.tip) note(ch.tip);
    if (ch?.con) note(`Drawback: ${ch.con}`, 'var(--ink)');
    if (help) note(help);
    end();
  };
  const studs = (label: string, v: number, def: number, step: number, min: number, max: number, set: (n: number) => void, help: string, off?: string) => {
    const { wrap, note, end } = opt(off);
    const i = num(v, (n) => { const x = Math.min(max, Math.max(min, n)); set(x); i.value = String(x); }, step, help); i.min = String(min); i.max = String(max); i.disabled = !!off;
    wrap.append(field(label, i));
    note(`${help} Range ${min} to ${max}, default ${def}.`);
    end();
  };
  const ends = (none: Choice, at: (where: string) => string, con?: string): Choice[] => [none,
    { v: 'start', t: 'Start', tip: at('the start (where the route was drawn from)'), con },
    { v: 'end', t: 'End', tip: at('the end'), con },
    { v: 'both', t: 'Both ends', tip: at('both ends'), con }];
  const gOff = r.guardRails ? undefined : 'only with Guard rails on';
  if (which === 'guard') {
  pick('Guard rail points', d.guardRailEnds, RAIL_DEFAULTS.guardRailEnds, ends(
    { v: 'none', t: 'None', tip: 'The guard rails run to both ends, with rail ends that join the next piece\'s guard rails.' },
    (w) => `The guard rails curve in to a point on the centre line at ${w}, as where a bridge starts.`),
  (v) => { r.guardRailEnds = v as DRoute['guardRailEnds']; }, gOff);
  studs('Guard rail gap, studs', d.guardRailGapStuds, RAIL_DEFAULTS.guardRailGapStuds, 0.05, 0.45, 1.25, (n) => { r.guardRailGapStuds = n; }, 'From each running rail\'s head to its guard rail. Real bridges: about a sixth of the gauge.', gOff);
  const pOff = gOff ?? (d.guardRailEnds === 'none' ? 'only with Guard rail points set' : undefined);
  studs('Point length, studs', d.guardRailTaperStuds, RAIL_DEFAULTS.guardRailTaperStuds, 1, 2, 24, (n) => { r.guardRailTaperStuds = n; }, 'From the point to where the guard rails run parallel. Shorter on a route too short for it.', pOff);
  pick('Point shape', d.guardRailTaperShape, RAIL_DEFAULTS.guardRailTaperShape, [
    { v: 'straight', t: 'Straight', tip: 'Straight in from the point, bent where they meet the parallel guard rails, as on real bridges.' },
    { v: 'curve', t: 'Curve', tip: 'One smooth curve from the point into the parallel guard rails.', con: 'Wider sooner, so fewer studs near the point.' }],
  (v) => { r.guardRailTaperShape = v as DRoute['guardRailTaperShape']; }, pOff);
  studs('Nose ramp, studs', d.guardRailNoseRampStuds, RAIL_DEFAULTS.guardRailNoseRampStuds, 0.25, 0, 5, (n) => { r.guardRailNoseRampStuds = n; }, 'The point\'s nose slopes from just above the bed up to the rail top over this length, so anything dragging rides over it. 0: no slope.', pOff);
  return;
  }
  const gs = routeGaugeStuds(design, r), dOff = r.dualGauge ? undefined : 'only with Dual gauge on';
  studs('Narrow gauge, studs', d.dualGaugeStuds, RAIL_DEFAULTS.dualGaugeStuds, 1, 1, 9, (n) => { r.dualGaugeStuds = Math.round(n); }, 'Studs between the narrow gauge\'s rails (2: LEGO narrow gauge).', dOff);
  const centred = d.dualShared === 'centre';
  if (r.dualGauge && d.dualGaugeStuds >= gs - (centred ? 1 : 0)) {
    const n = document.createElement('small'); n.className = 'desc'; n.style.fontWeight = '600';
    n.textContent = centred ? `Not built: centred, the narrow gauge must be ${gs - 2} studs or less (2 less than the track's ${gs}), so its rails clear the running rails.`
      : `Not built: the narrow gauge must be less than the track's ${gs} studs, so there is no third rail.`; body.append(n);
  }
  pick('Shared rail', d.dualShared, RAIL_DEFAULTS.dualShared, [
    { v: 'right', t: 'Right', tip: 'Both gauges use the right running rail, facing along the route as drawn.' },
    { v: 'left', t: 'Left', tip: 'Both gauges use the left running rail, facing along the route as drawn.' },
    { v: 'centre', t: 'None (centred)', tip: 'The narrow gauge runs up the middle on two rails of its own: four rails in all.', con: 'The narrow gauge must be 2 studs or more less than the track\'s. Left out through all points. More to print.' }],
  (v) => { r.dualShared = v as DRoute['dualShared']; }, dOff);
  pick('Ends meeting single gauge', d.dualPlainEnds, RAIL_DEFAULTS.dualPlainEnds, ends(
    { v: 'none', t: 'None', tip: 'The third rail has rail ends at both ends, to join the next dual-gauge piece.' },
    (w) => `The third rail stops short at ${w}, clear of a single-gauge piece's end connector.`, 'Narrow-gauge trains can\'t run on past that end.'),
  (v) => { r.dualPlainEnds = v as DRoute['dualPlainEnds']; }, dOff);
}

/** A curve's bank (superelevation): how far it leans in, and where it ramps from level. Always shown; locked on a straight, the ramps until there's a bank. */
function bankFields(sg: DSeg, mono: boolean): HTMLElement[] {
  // (a monorail curve: its own tilt, over the design's (Settings, Monorail banked curves); empty: the design's)
  if (sg.kind === 'curve' && mono) {
    const i = document.createElement('input');
    i.type = 'number'; i.step = '1'; i.min = '0'; i.max = String(MONO_BANK_MAX); i.value = sg.bank === undefined ? '' : String(sg.bank);
    i.placeholder = String(design.options?.monoBank ?? OPTION_DEFAULTS.monoBank ?? 0);
    i.title = `This curve's own tilt, degrees: its top leans in, the outer side up; sides upright, underside flat. Empty: the design's (Settings › Monorail › Bank curves, shown grey). 0 = level. Range 0 to ${MONO_BANK_MAX}; 10 at most advised.`;
    i.addEventListener('change', () => {
      const n = Number(i.value);
      if (i.value.trim() === '' || !Number.isFinite(n)) { delete sg.bank; i.value = ''; } else { sg.bank = Math.min(Math.max(n, 0), MONO_BANK_MAX); i.value = String(sg.bank); }
      delete sg.bankRamps;
      changed();
    });
    return [field('Bank °', i)];
  }
  // (a straight: no bank at all, so no rows for it)
  const curve = sg.kind === 'curve' && !mono ? sg : undefined;
  if (!curve) return [];
  const bank = num(curve?.bank ?? 0, (n) => {
    if (!curve) return;
    const v = Math.min(Math.max(n, 0), BANK_MAX);
    if (v > 0) curve.bank = v; else { delete curve.bank; delete curve.bankRamps; }
    soon(render);
  }, 0.5, 'The track leans in by this many degrees, about the inner rail: the outer rail is higher (4-stud gauge: 3° = 2.1 mm). The underside stays flat. 0 = level. Range 0 to 10, default 0.');
  bank.min = '0'; bank.max = String(BANK_MAX); bank.disabled = !curve;
  const sel = document.createElement('select');
  const choices: Record<BankRamps, [string, string]> = {
    both: ['Level at both route ends', 'Where the curve is at a route\'s end, the bank eases down to level before it (the ramps are set in the Banked curves settings). In the middle of a route the bank always eases from one curve to the next.'],
    start: ['Banked at the route\'s end', 'Where the curve ends a route, that end stays banked, to join more banked track; where it starts a route, it eases from level. Drawback: only banked track joins the banked end.'],
    end: ['Banked at the route\'s start', 'Where the curve starts a route, that end stays banked, to join more banked track; where it ends a route, it eases to level. Drawback: only banked track joins the banked end.'],
    none: ['Banked at both route ends', 'Where the curve is at a route\'s end, that end stays banked, to join more banked track. Drawback: only banked track joins it.'],
  };
  for (const [v, [t, tip]] of Object.entries(choices)) { const op = new Option(t, v); op.title = tip; sel.append(op); }
  sel.value = curve?.bankRamps ?? 'both';
  sel.title = choices[sel.value as BankRamps][1];
  sel.disabled = !curve?.bank;
  sel.addEventListener('change', () => { if (!curve) return; if (sel.value === 'both') delete curve.bankRamps; else curve.bankRamps = sel.value as BankRamps; changed(true); });
  // (where the ramps go is asked once there's a bank to ease)
  return [field('Bank °', bank), ...(curve.bank ? [field('At the track\'s ends', sel)] : [])];
}

// Which route cards are open (by the route's name, as the trackwork knows it: its place in the list changes as others are deleted or joined); the selected one always is.
const openCards = new Set<string>();
/** Selected cards folded by a click on their heading: folded, still selected (so the palette still lays on the route). A new selection opens its card again. */
const foldedCards = new Set<string>();
const cardId = (r: DRoute, i: number) => r.name || String(i);

/** The route cards' sections open (by title), the same for every card, remembered in this browser. */
/**
 * Expert tools shown (the routes panel's button): what an expert edits one by one, on the plan and in the cards (cuts,
 * cut paths, stretches, a track's own settings). Remembered in this browser, not kept in the design: a design is
 * built the same shown or hidden, and a track that has any of it says so on its card while they're hidden.
 */
let expertTools = false;
try { expertTools = localStorage.getItem('btd-expert') === '1'; } catch { /* fine */ }
const openParts: Set<string> = (() => { try { const v = JSON.parse(localStorage.getItem('btd-card-parts') ?? 'null'); if (Array.isArray(v)) return new Set<string>(v); } catch { /* (none kept) */ } return new Set(['Shape']); })();
const keepParts = () => { try { localStorage.setItem('btd-card-parts', JSON.stringify([...openParts])); } catch { /* (not kept) */ } };
// ---------- the tables ----------
/** The Tables panel: each table's name, colour and shape in studs, to change; buttons to add one of each kind. */
function renderTables() {
  const body = $('tables-body'), ts = design.tables ?? [];
  $('tables-count').textContent = ts.length ? ` (${ts.length})` : '';
  body.replaceChildren();
  const bar = document.createElement('div'); bar.className = 'tbar';
  // (a new table: among the tracks' starts (or at the origin), on the 8-stud grid)
  const at = (): [number, number] => {
    const rs = design.routes;
    if (!rs.length) return [0, 0];
    const xs = rs.map((r) => r.x), ys = rs.map((r) => r.y);
    return [Math.round((Math.min(...xs) + Math.max(...xs)) / 16) * 8, Math.round((Math.min(...ys) + Math.max(...ys)) / 16) * 8];
  };
  // (a new table lands beside the ones there are, not on them: shifted right till it's clear, its edge on theirs)
  const clear = (t: Table): Table => {
    const box = (q: Table) => { const o = tableOutline(q); return [Math.min(...o.map((p) => p[0])), Math.min(...o.map((p) => p[1])), Math.max(...o.map((p) => p[0])), Math.max(...o.map((p) => p[1]))]; };
    const b = box(t);
    let dx = 0;
    for (let pass = 0; pass <= ts.length; pass++) for (const o of ts) { const c = box(o); if (b[0] + dx < c[2] - 1e-6 && b[2] + dx > c[0] + 1e-6 && b[1] < c[3] - 1e-6 && b[3] > c[1] + 1e-6) dx = Math.max(dx, c[2] - b[0]); }
    return dx ? movedTable(t, Math.round(dx), 0) : t;
  };
  const add = (t0: Table) => { const t = clear(t0); design.tables = [...ts, { name: `Table ${ts.length + 1}`, color: TABLE_COLORS[ts.length % TABLE_COLORS.length], ...t }]; };
  bar.append(
    btn('+ Rectangle', () => { const [x, y] = at(); add({ shape: 'rect', x: x - 16, y: y - 32, w: 32, h: 64 }); }, 'Add a rectangular table, 32 x 64 studs'),
    btn('+ Curved', () => { const [x, y] = at(); add({ shape: 'arc', cx: x, cy: y, r0: 32, r1: 64, a0: 0, a1: 90 }); }, 'Add a curved table: a quarter ring, radius 32 to 64 studs round a centre'),
    btn('+ Any shape', () => { const [x, y] = at(); add({ shape: 'poly', pts: [[x - 16, y - 16], [x + 16, y - 16], [x + 24, y + 16], [x - 16, y + 16]] }); }, 'Add a table of any shape: its corners in studs'));
  // (ready-made ones: the usual 30" by 60" table and its 6 and 8 foot ones (a stud 8 mm: 96 by 190, 228 and 304 studs),
  // a baseplate, a straight module, a quarter-circle corner module for a curve's radius (8 studs either side of the track))
  const presets: [string, (x: number, y: number) => Table][] = [
    ...([[190, '60"', ', the usual one'], [228, '72"', ''], [304, '96"', '']] as const).map(([h, ft, usual]): [string, (x: number, y: number) => Table] =>
      [`Table 30" × ${ft} (96 × ${h} studs)${usual}`, (x, y) => ({ shape: 'rect', x: x - 48, y: y - h / 2, w: 96, h })]),
    ['Baseplate, 32 × 32', (x, y) => ({ shape: 'rect', x: x - 16, y: y - 16, w: 32, h: 32 })],
    ['Straight module, 32 × 96', (x, y) => ({ shape: 'rect', x: x - 16, y: y - 48, w: 32, h: 96 })],
    ...[40, 56, 104, 120].map((r): [string, (x: number, y: number) => Table] => [`Corner module for R${r}, a quarter`, (x, y) => ({ shape: 'arc', cx: x, cy: y, r0: r - 8, r1: r + 8, a0: 0, a1: 90 })]),
  ];
  const pre = document.createElement('select'); pre.title = 'Add a ready-made table, by the tracks';
  pre.append(new Option('+ Ready-made…', ''), ...presets.map(([n], k) => new Option(n, String(k))));
  pre.addEventListener('change', () => { const k = Number(pre.value); if (pre.value !== '') { const [x, y] = at(); add(presets[k][1](x, y)); changed(true); } pre.value = ''; });
  bar.append(pre);
  body.append(bar);
  if (ts.length && (design.options?.splitTrack ?? OPTION_DEFAULTS.splitTrack) !== 'lengths') { const p = document.createElement('div'); p.className = 'tnote'; p.style.color = 'var(--warn, #c0392b)'; p.textContent = 'Not used now: tables cut the track only with Long track cut into: Track pieces (Settings › Cutting and joints).'; body.append(p); }
  if (!ts.length) { const p = document.createElement('div'); p.className = 'tnote'; p.textContent = 'No tables. With tables, the track is cut where one meets the next: plain track at an ordinary track end; bought track\'s printed ballast along the seam. Only with Long track cut into: Track pieces.'; body.append(p); }
  ts.forEach((t, k) => {
    const card = document.createElement('div'); card.className = 'tcard';
    const head = document.createElement('div'); head.className = 'thead';
    const name = document.createElement('input'); name.type = 'text'; name.value = t.name ?? ''; name.placeholder = `Table ${k + 1}`;
    name.addEventListener('change', () => { t.name = name.value; changed(); });
    const col = document.createElement('input'); col.type = 'color'; col.value = t.color ?? TABLE_COLORS[k % TABLE_COLORS.length]; col.title = 'Its colour on the plan';
    col.addEventListener('input', () => { t.color = col.value; changed(false, true, false); });
    head.append(col, name, btn('✕', () => { if (t.locked) { canvas.say(lockedWhy(design, [], [k])!); return; } design.tables = ts.filter((x) => x !== t); if (!design.tables.length) delete design.tables; canvas.setSelection(canvas.selection()); }, 'Remove this table'));
    const f = document.createElement('div'); f.className = 'tfields';
    f.append(lockToggle(t));
    // (drawn again once it's taken: the number shown is the one kept, a width under 1 as 1)
    const n = (label: string, v: number, set: (x: number) => void, range: Range, step = 1) => f.append(field(label, num(v, (x) => { set(x); soon(render); }, step, '', range)));
    if (t.shape === 'rect') { n('x', t.x, (v) => { t.x = v; }, LIMITS.tablePlace); n('y', t.y, (v) => { t.y = v; }, LIMITS.tablePlace); n('width', t.w, (v) => { t.w = v; }, LIMITS.tableSize); n('length', t.h, (v) => { t.h = v; }, LIMITS.tableSize); }
    else if (t.shape === 'arc') {
      n('centre x', t.cx, (v) => { t.cx = v; }, LIMITS.tablePlace); n('centre y', t.cy, (v) => { t.cy = v; }, LIMITS.tablePlace);
      n('inner radius', t.r0, (v) => { t.r0 = v; }, LIMITS.tableRadius, 8); n('outer radius', t.r1, (v) => { t.r1 = v; }, LIMITS.tableRadius, 8);
      n('from °', t.a0, (v) => { t.a0 = v; }, LIMITS.tableAngle, 11.25); n('to °', t.a1, (v) => { t.a1 = v; }, LIMITS.tableAngle, 11.25);
    } else {
      const ta = document.createElement('textarea'); ta.rows = 2; ta.value = t.pts.map((p) => `${+p[0].toFixed(3)}, ${+p[1].toFixed(3)}`).join('; ');
      ta.title = 'Its corners in studs, x, y each, in order round it, separated by ;';
      const bad = document.createElement('div'); bad.className = 'tnote'; bad.style.color = 'var(--warn, #c0392b)';
      ta.addEventListener('change', () => {
        const parts = ta.value.split(';').map((v) => v.trim()).filter(Boolean), pts = parts.map((v) => v.split(',').map((x) => Number(x.trim())));
        const wrong = parts.filter((_, k) => pts[k].length !== 2 || !pts[k].every(Number.isFinite));
        bad.textContent = wrong.length ? `Not x, y: ${wrong.slice(0, 3).join('; ')}. Kept the corners as they were.` : pts.length < 3 ? 'It needs 3 corners at least. Kept the corners as they were.' : '';
        if (!bad.textContent) { t.pts = pts.map(([x, y]) => [clamp(x, LIMITS.tablePlace), clamp(y, LIMITS.tablePlace)] as [number, number]); changed(); soon(render); }
      });
      f.append(field('corners (x, y; …)', ta), bad);
    }
    const note = document.createElement('div'); note.className = 'tnote';
    note.textContent = t.shape === 'rect' ? 'Studs: its corner (x, y), width (x) and length (y). Place -10000 to 10000; width and length 1 to 2000.' : t.shape === 'arc' ? 'Studs: round its centre (-10000 to 10000), from the inner radius to the outer (0 to 2000); angles -360 to 360. Angles: 0° points right (+x), 90° up (+y), counterclockwise (not a route\'s heading, where 0° is up). A centre on a curve\'s centre puts the seams square across the track.' : '';
    card.append(head, f, ...(note.textContent ? [note] : []));
    body.append(card);
  });
}

// ---------- the parts palette ----------
/** The parts palette: LEGO's and BrickTracks' track pieces, each laid on the selected route's end (a switch's branch a new
 * route), or as a new route with none selected; the route it continues stays selected, to lay the next one on. */
function renderPalette() {
  const body = $('palette-body'), o = { ...OPTION_DEFAULTS, ...design.options } as PieceOptions;
  body.replaceChildren();
  const sel = canvas.selection().filter((i) => i < design.routes.length), at = sel.length === 1 ? sel[0] : undefined;
  const lay = (id: string, turn = 1) => {
    // (nothing selected: the part follows the pointer, its ends snapping onto open ends of the design, a click puts it down;
    // the track it is then stays selected, so the next part goes on its end: as the layout designer chains parts)
    // (a phone: the plan's under the panel)
    if (narrow()) setSide(undefined);
    if (at === undefined) { placingPart = true; setMode('select'); canvas.startPlacing(partDesign(design, id, turn)); return; }
    const { next } = placePart(design, id, at, turn, paletteFrom);
    canvas.setSelection([next]);
  };
  const note = (t: string, warn = false) => { const p = document.createElement('div'); p.className = 'tnote'; if (warn) p.style.color = 'var(--warn, #c0392b)'; p.textContent = t; body.append(p); };
  note(at !== undefined ? `Laid on the end of ${design.routes[at].name || `route ${at + 1}`}.` : sel.length > 1 ? (finger() ? 'Several routes selected: drag the part into place, its ends snap to open ends; Put down lays it. Select one route to lay parts on its end.' : 'Several routes selected: a part follows the pointer and snaps to open ends; click to put it down. Select one route to lay parts on its end.') : finger() ? 'Nothing selected: drag the part into place, its ends snap to open ends near them (Snap off places freely); Put down lays it. The next go on its end.' : 'Nothing selected: a part follows the pointer and its ends snap to open ends near them (hold Alt to place freely); click to put it down. The next go on its end.');
  if (at !== undefined) {
    const f = document.createElement('label'); f.className = 'pfrom'; f.title = 'Switches: which end of the switch goes on the end of the selected route. The route goes on through the switch to its toe; the other way out of the toe is a new route.';
    const sp = document.createElement('span'); sp.textContent = 'Switch laid from its';
    const sel = document.createElement('select');
    sel.append(new Option('toe (blades)', 'toe'), new Option('straight end', 'straight'), new Option('branch end', 'branch'));
    sel.value = paletteFrom; sel.addEventListener('change', () => { paletteFrom = sel.value as LaidFrom; });
    f.append(sp, sel); body.append(f);
  }
  for (const maker of ['LEGO', 'BrickTracks'] as const) {
    const g = document.createElement('div'); g.className = 'pgroup';
    const h = document.createElement('b'), sw = document.createElement('i');
    sw.style.background = `#${(maker === 'LEGO' ? LEGO_COLOR : BRICKTRACKS_COLOR).toString(16).padStart(6, '0')}`;
    h.append(sw, maker); g.append(h);
    for (const p of PALETTE.filter((q) => q.maker === maker)) {
      if (!p.turns) { g.append(btn(p.name, () => lay(p.id), p.title)); continue; }
      const pair = document.createElement('span'); pair.className = 'ppair';
      pair.append(btn(`↶ ${p.name}`, () => lay(p.id, 1), `${p.title}. Turning left`), btn('↷', () => lay(p.id, -1), `${p.title}. Turning right`));
      g.append(pair);
    }
    body.append(g);
  }
  const bought = o.legoTrack ?? 'lego';
  if (bought === 'print') note('Bought track is set to Printed (Settings › Bought track): these are printed, not bought.', true);
  else if (bought === 'lego-only') note('Bought track is set to LEGO\'s only (Settings › Bought track): the BrickTracks parts are printed.', true);
  else if (o.splitTrack !== 'lengths') note('Bought only with Long track cut into: Track pieces (Settings › Cutting and joints): now they\'re printed.', true);
  else if (design.gaugeStuds !== 4) note('Bought only at a gauge of 4 studs: now they\'re printed.', true);
}

// ---------- a full circle ----------
/** Switches: which end sits on the selected route's end (the toe, the end of the straight, or of the branch). */
let paletteFrom: LaidFrom = 'toe';
/** The group being placed is one part from the palette (not a template): once put down, its track is selected to lay the next on. */
let placingPart = false;
let circleR = 40, circleN = 16, circleNEdited = false;
/** Full circle: a radius and a number of pieces; says what a piece is (its size, and whether it fits the bed) before it's added. */
function renderCircle() {
  const body = $('circle-body'), o = { ...OPTION_DEFAULTS, ...design.options } as PieceOptions;
  body.replaceChildren();
  const field = (label: string, v: number, min: number, max: number, step: number, tip: string, on: (n: number) => void) => {
    const f = document.createElement('label'); f.className = 'field'; const sp = document.createElement('span'); sp.textContent = label; sp.title = tip;
    const inp = document.createElement('input'); inp.type = 'number'; inp.min = String(min); inp.max = String(max); inp.step = String(step); inp.value = String(v); inp.title = tip;
    inp.addEventListener('input', () => { const n = Number(inp.value); if (inp.value !== '' && Number.isFinite(n)) on(n); });
    // (what was typed, put right in place: not drawn again, which would lose a click on Add)
    inp.addEventListener('change', () => { inp.value = String(inp === rIn.current ? circleR : circleN); });
    f.append(sp, inp); stepped(inp, f); return { f, inp };
  };
  const rIn: { current?: HTMLInputElement } = {};
  const info = document.createElement('div'); info.className = 'cnote';
  const fit = document.createElement('div'); fit.className = 'cnote';
  const show = () => {
    const pf = pieceFit(circleR, circleN, { gaugeStuds: design.gaugeStuds, ballast: o.ballast, printBedX: o.printBedX, printBedY: o.printBedY });
    info.textContent = piecesText(circleN);
    fit.textContent = pf.text; fit.className = `cnote${pf.fit === 'fits' ? '' : ' warn'}`;
  };
  const r = field('Radius, studs', circleR, LIMITS.radius[0], LIMITS.radius[1], 8, `${rangeText(LIMITS.radius)} The usual radii are 24 + 8k.`, (n) => {
    circleR = cleanRadius(n); if (!circleNEdited) circleN = defaultPieces(circleR);
    n2.inp.value = String(circleN); show();
  });
  rIn.current = r.inp;
  const n2 = field('Pieces', circleN, PIECES[0], PIECES[1], 1, `Equal pieces round it: a whole number, ${PIECES[0]} to ${PIECES[1]}. R40 and smaller: 16; R56 to R120: 32; larger: 64.`, (n) => { circleN = cleanPieces(n); circleNEdited = true; show(); });
  const add = btn('Add circle', () => {
    const i = addCircle(design, nextName(), circleR, circleN);
    canvas.setSelection([i]); changed(true); canvas.fit();
  }, 'Add the circle as one route, clear of the routes there are');
  add.classList.add('add');
  show();
  body.append(r.f, n2.f, info, fit);
  // (the build cuts a curve where its own pieces join only with pieces cut to length and bought track on: else by length from the start, which makes unequal pieces)
  if (o.splitTrack !== 'lengths') { const w = document.createElement('div'); w.className = 'cnote warn'; w.textContent = 'Equal pieces need Long track cut into: Track pieces (Settings › Cutting and joints).'; body.append(w); }
  else if ((o.legoTrack ?? 'lego') === 'print') { const w = document.createElement('div'); w.className = 'cnote warn'; w.textContent = 'Equal pieces need Bought track set to something other than Printed (Settings › Bought track): now the track is cut by length from the start.'; body.append(w); }
  body.append(add);
}

/**
 * The Cut paths panel (expert): the cuts drawn along and between tracks. Add a cut path… (then clicks on the plan),
 * and each path there is: where it runs, how its two sides join (the design's joint, or its own), whether the last
 * build made it (and why not), ✕. A click on a row selects the path on the plan.
 */
function renderCutPaths() {
  const body = $('cutpaths-body'), ps = design.expert?.cutPaths ?? [];
  $('cutpaths-count').textContent = ps.length ? ` (${ps.length})` : '';
  body.replaceChildren();
  const small = (text: string, warn = false) => { const n = document.createElement('small'); n.className = 'desc'; n.style.color = warn ? 'var(--warn)' : 'var(--muted)'; n.style.display = 'block'; n.textContent = text; return n; };
  // (the expert tools hidden: the panel only where the design has cut paths, saying so, with Show)
  $('cutpaths').hidden = !expertTools && !ps.length;
  if (!expertTools) { const note = designByHandNote(design); if (note) body.append(byHandRow(`${note}: they are made as drawn.`)); return; }
  body.append(small('Cuts drawn by hand where tracks are one part (points, a crossover): along a track, between two tracks, or across them. A path runs between the studs, never through one, and cuts every part it crosses from edge to edge. Not through a blade or a frog.'));
  const bar = document.createElement('div'); bar.className = 'tbar';
  const addB = document.createElement('button'); addB.type = 'button'; addB.textContent = 'Add a cut path…';
  addB.title = 'Then click its points on the plan: they snap to the corners between studs. Start outside the part (or on another cut) and end outside it. Enter ends the path, Esc cancels.';
  addB.addEventListener('click', () => { canvas.drawCutPath(); addB.blur(); });
  bar.append(addB); body.append(bar);
  if ((design.options?.cutParts ?? OPTION_DEFAULTS.cutParts) === 'no') { if (ps.length) body.append(small('Not made now: Cut into print parts is No (Settings › Cutting and joints).', true)); }
  else if ((design.options?.splitTrack ?? OPTION_DEFAULTS.splitTrack) !== 'lengths' && ps.length) body.append(small('Cut paths are made only with Long track cut into: Track pieces (Settings › Cutting and joints).', true));
  // (named as Settings › Cutting and joints › Parts join with names them)
  const jointNames: Record<PathJoint, string> = { lego: 'Rail tongues + peg and clip', dovetail: 'Rail tongues + dovetails', axle: 'Rail tongues + LEGO axles', flataxle: 'Straight cuts + LEGO axles', butt: 'Straight cuts' };
  ps.forEach((p, k) => {
    const row = document.createElement('div'); row.className = 'cprow'; row.style.cssText = 'border-top:1px solid var(--line);padding:6px 0';
    const a = p.pts[0], z = p.pts[p.pts.length - 1], head = document.createElement('button'); head.type = 'button'; head.className = 'rreset';
    head.textContent = `Cut path ${k + 1}: ${+a[0].toFixed(1)}, ${+a[1].toFixed(1)} to ${+z[0].toFixed(1)}, ${+z[1].toFixed(1)} (studs)${p.pts.length > 2 ? `, ${p.pts.length - 2} turn${p.pts.length > 3 ? 's' : ''}` : ''}`;
    head.title = 'Select this cut path on the plan: drag its corners or the path, Delete removes it';
    head.addEventListener('click', () => canvas.selectItem({ kind: 'cutpath', id: p.id }));
    const sel = document.createElement('select');
    sel.title = 'How the two sides of this cut join. Design default: as Settings › Cutting and joints › Parts join with.';
    sel.append(new Option('Joint: design default', ''), ...PATH_JOINTS.map((j) => new Option(`Joint: ${jointNames[j]}`, j)));
    sel.value = p.joint ?? '';
    sel.addEventListener('change', () => { if (sel.value) p.joint = sel.value as PathJoint; else delete p.joint; changed(true); });
    const out = btn('✕', () => { design.expert!.cutPaths = ps.filter((q) => q !== p); tidyExpert(design); { const si = canvas.selItem; if (si?.kind === 'cutpath' && si.id === p.id) canvas.selectItem(undefined); } }, 'Take this cut path out');
    out.style.cssText = 'flex:none;width:auto;padding:2px 8px'; out.setAttribute('aria-label', `Take cut path ${k + 1} out`);
    const pair = document.createElement('div'); pair.style.cssText = 'display:flex;gap:4px;align-items:center;margin-top:4px'; sel.style.cssText = 'min-width:0;flex:1'; sel.setAttribute('aria-label', `Cut path ${k + 1}: joint`); pair.append(sel, out);
    row.append(head, pair);
    const not = canvas?.overlay?.pathsNot?.find((n) => n.id === p.id);
    if (not) row.append(small(`Not made: ${not.why}.`, true));
    body.append(row);
  });
}

/** Each cut path as it was at the last finished action, with the tracks it lies between and where they were. */
let pathsWere = new Map<string, { pts: string; moved?: string; tracks: { r: DRoute; was: PlacedRoute }[] }>();
const placedOf = (r: DRoute): PlacedRoute => ({ x: r.x, y: r.y, heading: r.heading, segs: structuredClone(r.segs) });
/**
 * A cut path goes with the tracks it lies between when they're all moved, turned or mirrored together (cutpaths.ts
 * sharedMove), worked out from how they were at the last finished action; if only some move, or one is reshaped, it
 * stays where it is (and the build says so if it then cuts nothing). Only paths nothing else has changed since.
 */
function followCutPaths(record: boolean) {
  for (const p of design.expert?.cutPaths ?? []) {
    const was = pathsWere.get(p.id), now = JSON.stringify(p.pts);
    if (!was || !was.tracks.length || (now !== was.pts && now !== was.moved)) continue;
    const f = was.tracks.every((t) => design.routes.includes(t.r)) ? sharedMove(was.tracks.map((t) => t.was), was.tracks.map((t) => placedOf(t.r))) : undefined;
    p.pts = f ? movedPath({ ...p, pts: JSON.parse(was.pts) as CutPath['pts'] }, f).pts : JSON.parse(was.pts);
    was.moved = JSON.stringify(p.pts);
  }
  if (record) noteCutPaths();
}
/** The cut paths noted as they are now, with their tracks (an action finished, or another design opened). */
function noteCutPaths() {
  const ps = design.expert?.cutPaths;
  if (!ps?.length) { pathsWere = new Map(); return; }
  const rts = toRoutes(design);
  pathsWere = new Map(ps.map((p) => [p.id, { pts: JSON.stringify(p.pts), tracks: pathTracks(p.pts, rts).filter((i) => !isMono(design.routes[i])).map((i) => ({ r: design.routes[i], was: placedOf(design.routes[i]) })) }]));
}

/**
 * The card of the selected cut, cut path, stretch or joint (items.ts), over the routes' cards: what it is, its
 * numbers, Delete, and what can be done with it. Nothing of those selected: no card.
 */
function renderItemCard() {
  const box = $('itemcard'), it = canvas?.selItem, js = it ? canvas.jointList() : [], label = it && itemLabel(design, it, js);
  box.replaceChildren(); box.hidden = !it || !label;
  if (!it || !label) return;
  // (several cuts and cut paths selected at once: how many, what moves them, Delete)
  const several = canvas.selItems().filter(boxable);
  if (several.length > 1) {
    const title = document.createElement('b'); title.textContent = itemsLabel(several); box.append(title);
    const n = document.createElement('small'); n.className = 'desc';
    n.textContent = 'Drag one on the plan to move them all, or press an arrow key: a cut goes along its own track by whole studs, a cut path over the stud grid. Where one can\'t go, none moves. Shift+click a cut, or hold a finger on it, to add it or take it out.';
    const row = document.createElement('div'); row.className = 'row';
    const del = document.createElement('button'); del.type = 'button'; del.className = 'danger'; del.textContent = `Delete ${several.length}`; del.title = 'Take them all out (Del). Undo brings them back.';
    del.addEventListener('click', () => canvas.deleteItem());
    const one = document.createElement('button'); one.type = 'button'; one.textContent = 'Select none'; one.title = 'Let go of them (Esc)'; one.addEventListener('click', () => canvas.selectItem(undefined));
    row.append(del, one); box.append(n, row);
    return;
  }
  const small = (text: string, warn = false) => { const n = document.createElement('small'); n.className = warn ? 'desc warn' : 'desc'; n.textContent = finger() ? forFingers(text) : text; box.append(n); return n; };
  const title = document.createElement('b'); title.textContent = label.replace(/,.*$/, ''); box.append(title);
  const row = document.createElement('div'); row.className = 'row';
  const del = document.createElement('button'); del.type = 'button'; del.className = 'danger'; del.textContent = 'Delete'; del.title = 'Take it out (Del). Undo brings it back.';
  del.addEventListener('click', () => canvas.deleteItem());
  const showCard = (i: number, part: string) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = `Show ${design.routes[i].name || `route ${i + 1}`}'s card`; b.title = `Select the track and open its card at ${part}`; b.addEventListener('click', () => { openParts.add(part); keepParts(); canvas.setSelection([i]); }); return b; };
  if (it.kind === 'cut') {
    const r = design.routes[it.route], L = cutLength(r), at = r.cuts![it.k];
    const inp = document.createElement('input'); inp.type = 'number'; inp.step = '1'; inp.min = String(CUT_MIN); inp.max = String(Math.max(CUT_MIN, Math.floor(L - CUT_MIN))); inp.value = String(at);
    inp.title = `This cut, studs from the track's start. Range ${CUT_MIN} to ${+(L - CUT_MIN).toFixed(1)}.`;
    inp.addEventListener('change', () => {
      const n = Number(inp.value), why = inp.value.trim() === '' || !Number.isFinite(n) ? 'Type how far along the cut is, studs' : setCut(r, it.k, n);
      if (why) { canvas.say(why); inp.value = String(at); return; }
      const k = (r.cuts ?? []).findIndex((c) => Math.abs(c - n) < 1e-3);
      coalesceNext = `cut:${it.route}:${it.k}`; changed(); canvas.selectItem(k >= 0 ? { kind: 'cut', route: it.route, k } : undefined); updateSelbar(); soon(render);
    });
    box.append(field('Studs from the start', inp));
    small(`An ordinary track end each side. Range ${CUT_MIN} to ${+(L - CUT_MIN).toFixed(1)}, at least ${CUT_MIN} from the track's other cuts. Drag it on the plan, or press an arrow key.`);
    if (lostCuts(r).includes(at)) small(`Past the end of the track (${+L.toFixed(1)} studs long): it isn't made.`, true);
    row.append(del, showCard(it.route, 'Cuts into parts'));
  } else if (it.kind === 'stretch') {
    const r = design.routes[it.route], st = r.stretches![it.k], L = cutLength(r);
    const num = (which: 'from' | 'to') => {
      const inp = document.createElement('input'); inp.type = 'number'; inp.step = '1'; inp.min = '0'; inp.max = String(Math.ceil(L)); inp.value = String(st[which]);
      inp.title = `Where the stretch ${which === 'from' ? 'starts' : 'ends'}, studs from the track's start. Range 0 to ${Math.ceil(L)}.`;
      inp.setAttribute('aria-label', `Selected stretch: ${which}`);
      inp.addEventListener('change', () => {
        const n = Math.round(Number(inp.value)), from = which === 'from' ? n : st.from, to = which === 'to' ? n : st.to;
        const why = inp.value.trim() === '' || !Number.isFinite(n) ? 'Type how far along, studs' : stretchProblem(r, from, to, it.k);
        if (why) { canvas.say(why); inp.value = String(st[which]); return; }
        st.from = from; st.to = to; r.stretches!.sort((a, b) => a.from - b.from);
        coalesceNext = `stretch:${it.route}:${it.k}:${which}`; changed(); canvas.selectItem({ kind: 'stretch', route: it.route, k: r.stretches!.indexOf(st) }); soon(render);
      });
      return inp;
    };
    const pair = document.createElement('span'); pair.className = 'pair'; pair.append(num('from'), ' to ', num('to'));
    { const fl = field('Studs from the start', pair); fl.classList.add('stack'); box.append(fl); }
    small(`Whole studs, 0 to ${Math.ceil(L)}, at least ${STRETCH_MIN} long, not over another stretch. Drag it or its ends on the plan, or press an arrow key. What it has: ${Object.keys(st.own).length ? Object.keys(st.own).map((k) => OWN_LABELS[k as RouteKey]).join(', ') : 'nothing of its own yet'} (the track's card below, Bed and underside).`);
    row.append(del);
  } else if (it.kind === 'cutpath') {
    const p = design.expert!.cutPaths!.find((q) => q.id === it.id)!;
    p.pts.forEach((q, k) => {
      const num = (ax: 0 | 1) => {
        const inp = document.createElement('input'); inp.type = 'number'; inp.step = '1'; inp.value = String(q[ax]);
        inp.title = `Corner ${k + 1}'s ${ax ? 'y' : 'x'}, studs on the plan: it goes to the nearest corner between studs.`; inp.setAttribute('aria-label', `Corner ${k + 1} ${ax ? 'y' : 'x'}`);
        inp.addEventListener('change', () => {
          const n = Number(inp.value), to: [number, number] = [ax ? q[0] : n, ax ? n : q[1]];
          const why = inp.value.trim() === '' || !Number.isFinite(n) ? 'Type where the corner is, studs' : canvas.setPathCorner(it.id, k, to);
          if (why) { canvas.say(why); inp.value = String(q[ax]); return; }
          coalesceNext = `path:${it.id}:${k}:${ax}`; changed(); soon(render);
        });
        return inp;
      };
      const pair = document.createElement('span'); pair.className = 'pair'; pair.append(num(0), ', ', num(1));
      box.append(field(`${k === 0 ? 'Starts at' : k === p.pts.length - 1 ? 'Ends at' : `Corner ${k + 1}`} x, y`, pair));
    });
    small('Studs on the plan; each corner sits between studs. Drag a corner or the path on the plan, or press an arrow key. How its sides join: the Cut paths panel.');
    const not = canvas.overlay?.pathsNot?.find((n) => n.id === it.id);
    if (not) small(`Not made: ${not.why}.`, true);
    row.append(del);
  } else if (it.kind === 'rail') {
    // (a rail edit: where it is, to type; moved along as the plan's drag moves it; its side and size are on the track's card)
    const r = design.routes[it.route], e = railEditAt(r.railEdits, it.what, it.k)!, L = cutLength(r);
    const moved = (by: number, key: string, was: HTMLInputElement, back: number) => {
      const put = moveRailEdit(r, it.what, it.k, by);
      if (!put.edits) { canvas.say(put.why ?? 'It can\'t go there'); was.value = String(back); return; }
      r.railEdits = put.edits; coalesceNext = `rail:${it.route}:${it.what}:${key}`; changed(); canvas.selectItem({ kind: 'rail', route: it.route, what: it.what, k: put.k! }); updateSelbar(); soon(render);
    };
    if ('at' in e) {
      const inp = document.createElement('input'); inp.type = 'number'; inp.step = '0.25'; inp.min = '1'; inp.max = String(+(L - 1).toFixed(2)); inp.value = String(e.at);
      inp.title = `This gap, studs from the track's start. Range 1 to ${+(L - 1).toFixed(2)}.`; inp.setAttribute('aria-label', 'Selected rail gap: studs from the start');
      inp.addEventListener('change', () => { const n = Number(inp.value); if (inp.value.trim() === '' || !Number.isFinite(n)) { canvas.say('Type how far along the gap is, studs'); inp.value = String(e.at); return; } moved(n - e.at, 'at', inp, e.at); });
      box.append(field('Studs from the start', inp));
      small(`Range 1 to ${+(L - 1).toFixed(2)}: between the track's end connectors. Drag it on the plan, or press an arrow key. Its rail and width: the track's card, Rails.`);
    } else {
      const inp = document.createElement('input'); inp.type = 'number'; inp.step = '1'; inp.min = '0'; inp.max = String(Math.max(0, Math.floor(L) - (e.to - e.from))); inp.value = String(e.from);
      inp.title = `Where it starts, studs from the track's start; it stays ${e.to - e.from} studs long. Range 0 to ${Math.max(0, Math.floor(L) - (e.to - e.from))}.`; inp.setAttribute('aria-label', 'Selected rail: starts at, studs');
      inp.addEventListener('change', () => { const n = Math.round(Number(inp.value)); if (inp.value.trim() === '' || !Number.isFinite(n)) { canvas.say('Type where it starts, studs'); inp.value = String(e.from); return; } moved(n - e.from, 'from', inp, e.from); });
      box.append(field('Starts at, studs', inp));
      small(`Whole studs, 0 to ${Math.max(0, Math.floor(L) - (e.to - e.from))}; it stays ${e.to - e.from} studs long. Drag it on the plan, or press an arrow key. Its length, side and gap: the track's card, Rails.`);
    }
    row.append(del, showCard(it.route, 'Rails'));
  } else if (it.kind === 'sleeper') {
    sleeperControls(box, it, true);
    row.append(showCard(it.route, 'Sleepers'));
  } else if (it.kind === 'free') {
    // (stage 4: a rail or sleeper laid by hand: where it is, to type; Delete)
    const list = design.expert?.free ?? [], k = list.findIndex((f) => f.id === it.id), f = list[k];
    if (f) {
      const set = (next: FreeItem, tag: string) => { const why = freeProblem(next); if (why) { canvas.say(why); soon(drawItemCard); return; } list[k] = next; coalesceNext = `free:${f.id}:${tag}`; changed(true); soon(drawItemCard); };
      const numIn = (v: number, step: number, label: string, put: (n: number) => void, lo?: number, hi?: number) => {
        const inp = document.createElement('input'); inp.type = 'number'; inp.step = String(step); inp.value = String(v); inp.setAttribute('aria-label', label);
        if (lo !== undefined) inp.min = String(lo); if (hi !== undefined) inp.max = String(hi);
        inp.addEventListener('change', () => { const n = Number(inp.value); if (inp.value.trim() === '' || !Number.isFinite(n)) { inp.value = String(v); return; } put(n); });
        return inp;
      };
      const pair = (a: HTMLInputElement, b: HTMLInputElement) => { const sp = document.createElement('span'); sp.className = 'pair'; sp.append(a, ', ', b); return sp; };
      if (f.kind === 'rail') {
        box.append(field('From x, y', pair(numIn(f.a[0], 1, 'Rail from x', (n) => set({ ...f, a: [n, f.a[1]] }, 'ax')), numIn(f.a[1], 1, 'Rail from y', (n) => set({ ...f, a: [f.a[0], n] }, 'ay')))));
        box.append(field('To x, y', pair(numIn(f.b[0], 1, 'Rail to x', (n) => set({ ...f, b: [n, f.b[1]] }, 'bx')), numIn(f.b[1], 1, 'Rail to y', (n) => set({ ...f, b: [f.b[0], n] }, 'by')))));
        small(`Studs on the plan. ${RAIL_MIN} to ${RAIL_MAX} studs long. On a track's part it's part of it; what lies off every part prints on its own. Drag it, or a round end, on the plan.`);
      } else {
        box.append(field('Middle x, y', pair(numIn(f.at[0], 0.5, 'Sleeper x', (n) => set({ ...f, at: [n, f.at[1]] }, 'x')), numIn(f.at[1], 0.5, 'Sleeper y', (n) => set({ ...f, at: [f.at[0], n] }, 'y')))));
        box.append(field('Turned, degrees', numIn(f.heading, 22.5, 'Sleeper turned', (n) => set({ ...f, heading: n }, 'h'))));
        box.append(field('Long, studs', numIn(f.len, 1, 'Sleeper length', (n) => set({ ...f, len: n }, 'len'), SLEEPER_LEN[0], SLEEPER_LEN[1])));
        small(`Studs on the plan. ${SLEEPER_LEN[0]} to ${SLEEPER_LEN[1]} studs long, the design's sleeper width (default 2). On a track's part it's part of it; off every part it prints on its own.`);
      }
      row.append(del);
    }
  } else if (it.kind === 'run') {
    // (stage 3: one running rail: a piece of it, its ends to type, cut a stretch out of it, delete it; or a stretch of it
    // taken out, to type where, or put the rail back; and the whole rail as the app lays it again)
    const r = design.routes[it.route], L = cutLength(r), outs = (r.railEdits?.out ?? []).filter((q) => q.side === it.side);
    const put = (p: PiecePut, k = it.k, tag = 'run') => {
      if (!p.edits && p.why) { canvas.say(p.why); soon(drawItemCard); return; }
      if (p.edits) r.railEdits = p.edits; else delete r.railEdits;
      coalesceNext = `run:${it.route}:${it.side}:${tag}`; changed(true); canvas.selectItem(p.edits || !it.out ? { kind: 'run', route: it.route, side: it.side, k } : undefined); soon(render);
    };
    const numIn = (v: number, lo: number, hi: number, label: string, set: (n: number) => void) => {
      const inp = document.createElement('input'); inp.type = 'number'; inp.step = '1'; inp.min = String(lo); inp.max = String(+hi.toFixed(2)); inp.value = String(+v.toFixed(2)); inp.setAttribute('aria-label', label);
      inp.addEventListener('change', () => { const n = Number(inp.value); if (inp.value.trim() === '' || !Number.isFinite(n)) { inp.value = String(v); return; } set(n); });
      return inp;
    };
    if (!it.out) {
      const p = railPieces(L, r.railEdits, it.side)[it.k];
      if (p) {
        box.append(field('From, studs', numIn(p.from, 0, L, `The ${it.side} rail: from`, (n) => put(setRailPiece(r, it.side, it.k, n, p.to), it.k, 'from'))));
        box.append(field('To, studs', numIn(p.to, 0, L, `The ${it.side} rail: to`, (n) => put(setRailPiece(r, it.side, it.k, p.from, n), it.k, 'to'))));
        small(`Whole studs, 0 to ${+L.toFixed(2)}; a stud long at least, a stud from the next piece of this rail. Drag its round ends on the plan to make it longer or shorter, or the rail to slide it.`);
        const cut = document.createElement('button'); cut.type = 'button'; cut.textContent = 'Cut 2 studs out of the middle'; cut.title = 'Take a 2-stud stretch out of the middle of this rail: two pieces left (an isolating cut, or room for something else)';
        cut.addEventListener('click', () => put(cutOutOfPiece(r, it.side, it.k), it.k, 'cut'));
        row.append(cut, del);
      }
    } else {
      const o = outs[it.k];
      if (o) {
        const setOut = (from: number, to: number) => {
          const a = Math.max(0, Math.round(Math.min(from, to))), b = Math.min(L, Math.round(Math.max(from, to)) >= L - 0.5 ? L : Math.round(Math.max(from, to)));
          const next = cleanRailEdits({ ...r.railEdits, out: [...(r.railEdits?.out ?? []).filter((q) => q !== o), { side: it.side, from: a, to: b }] });
          put({ edits: next }, Math.max(0, (next?.out ?? []).filter((q) => q.side === it.side).findIndex((q) => q.from <= a && q.to >= b)), 'out');
        };
        box.append(field('Taken out from, studs', numIn(o.from, 0, L, `The ${it.side} rail taken out: from`, (n) => setOut(n, o.to))));
        box.append(field('To, studs', numIn(o.to, 0, L, `The ${it.side} rail taken out: to`, (n) => setOut(o.from, n))));
        small('No rail here: the bed under it stays. A stud long at least.');
        const back = document.createElement('button'); back.type = 'button'; back.textContent = 'Put the rail back'; back.title = 'The rail runs here again (Undo takes it out again)';
        back.addEventListener('click', () => canvas.deleteItem()); row.append(back);
      }
    }
    if (outs.length) {
      const rs = document.createElement('button'); rs.type = 'button'; rs.className = 'reset1'; rs.textContent = `Reset the ${it.side} rail`; rs.title = 'The whole rail as the app lays it: every stretch taken out put back';
      rs.addEventListener('click', () => { const next = resetRailSide(r.railEdits, it.side); if (next) r.railEdits = next; else delete r.railEdits; coalesceNext = undefined; changed(true); canvas.selectItem({ kind: 'run', route: it.route, side: it.side, k: 0 }); soon(render); });
      row.append(rs);
    }
    row.append(showCard(it.route, 'Rails'));
  } else if (it.kind === 'tw' && it.blade !== undefined) {
    // (stage 5: one blade of points: how much longer it is than worked out, whether it moves, its shape; each locked with why
    // where the set's machinery doesn't let one blade have its own)
    const b = it.blade, pit = canvas.overlay?.items?.find((q) => q.kind === 'points' && q.key === it.key), cur = design.trackwork?.points?.[it.key] ?? {};
    const mech = cur.mech ?? design.options?.mechStyle ?? OPTION_DEFAULTS.mechStyle, two = (cur.blades ?? design.options?.pointBlades ?? OPTION_DEFAULTS.pointBlades) !== 1;
    const three = new Set(twList.filter((q) => q.kind === 'points' && q.key === it.key).flatMap((q) => q.routes ?? [])).size > 2;
    const lock = pit?.joined ? 'both blades are on one plate (narrow gauge): they\'re one piece, set on the points\' own card'
      : three ? 'a three-way\'s blades are worked out together' : mech !== 'plates' ? 'on spring tines both blades turn on one pivot: lengthen both on the points\' own card (Blades lengthened)'
      : !two || pit?.fixed === b ? 'this blade is fixed (a single-point switch): only the moving one is lengthened' : undefined;
    const inp = document.createElement('input'); inp.type = 'number'; inp.step = '0.25'; inp.min = '0'; inp.max = '8'; inp.value = String((cur.bladeHeel?.[b] ?? 0) / 8); inp.disabled = !!lock;
    inp.setAttribute('aria-label', `Blade ${b === 0 ? 'a' : 'b'} longer, studs`);
    inp.addEventListener('change', () => { const n = Number(inp.value); canvas.setBladeHeel(it.key, b, Number.isFinite(n) ? n : 0); coalesceNext = `blade:${it.key}:${b}`; changed(true); soon(drawItemCard); });
    const f1 = field('Longer than worked out, studs', inp); f1.classList.add('stack'); f1.append(rangeNote(lock ? `Locked: ${lock}.` : '0 to 8, default 0. Its heel, and its plate\'s pin, that much further on: the blade swings through a smaller angle. Drag its round end on the plan too.')); box.append(f1);
    // (moves or is fixed: a single-point switch, the other blade the one that moves; the curved route's blade is the one that moves by default)
    if (!pit?.joined && !three && pit?.blades?.length === 2) {
      const turn = (l: [number, number][]) => { const h = (a: [number, number], c: [number, number]) => Math.atan2(c[1] - a[1], c[0] - a[0]); const t = Math.abs(h(l[l.length - 2], l[l.length - 1]) - h(l[0], l[1])); return Math.min(t, 2 * Math.PI - t); };
      const curved = turn(pit.blades[0]) >= turn(pit.blades[1]) ? 0 : 1, fixedNow = two ? undefined : pit.fixed;
      const sel = document.createElement('select');
      sel.append(new Option('Moves (both blades move)', 'both'), new Option('Moves (it alone: the other blade fixed)', 'alone'), new Option('Fixed (the other blade moves alone)', 'fixed'));
      sel.value = fixedNow === undefined ? 'both' : fixedNow === b ? 'fixed' : 'alone';
      sel.addEventListener('change', () => {
        const g = ((design.trackwork ??= {}).points ??= {}), e = { ...g[it.key] };
        if (sel.value === 'both') { delete e.blades; delete e.single; }
        else { const fixedB = sel.value === 'fixed' ? b : 1 - b; e.blades = 1; if (fixedB === 1 - curved) delete e.single; else e.single = 'straight'; }
        if (Object.keys(e).length) g[it.key] = e; else delete g[it.key];
        changed(true); soon(drawItemCard);
      });
      const f2 = field('This blade', sel); f2.classList.add('stack'); box.append(f2);
    }
    small('Its shape (sprung, rigid, realistic) is the set\'s: the two blades share the slider and the hold-down lip. Set it on the points\' own card.');
    const ed = (cur.bladeHeel?.[b] ?? 0) > 0;
    if (ed) { const r = document.createElement('button'); r.type = 'button'; r.className = 'reset1'; r.textContent = 'Reset this blade'; r.title = 'As long as worked out again'; r.addEventListener('click', () => { canvas.setBladeHeel(it.key, b, 0); changed(true); soon(drawItemCard); }); row.append(r); }
    const all = document.createElement('button'); all.type = 'button'; all.textContent = 'The points\' own card'; all.title = 'Both blades\' settings: shape, mechanism, taken out';
    all.addEventListener('click', () => canvas.selectItem({ kind: 'tw', tw: 'points', key: it.key })); row.append(all);
  } else if (it.kind === 'tw') {
    // (the app's trackwork, tapped on the plan: the Trackwork panel's controls for it, here; points and check rails taken out by Take out)
    drawTrackwork(twList, { kind: it.tw, key: it.key }, box);
    if (it.tw === 'points' || it.tw === 'check') {
      const out = document.createElement('button'); out.type = 'button'; out.className = 'danger'; out.textContent = 'Take out';
      out.title = it.tw === 'points' ? 'No points here: both tracks\' rails run through as plain track (Undo, or Built on this card, puts them back)' : 'No check rail here (Undo, or Reset this, puts it back)';
      out.disabled = it.tw === 'points' ? canvas.pointsState(it.key).state !== 'built' : !!design.trackwork?.check?.[it.key]?.off;
      out.addEventListener('click', () => canvas.deleteItem()); row.append(out);
    }
    const tw = document.createElement('button'); tw.type = 'button'; tw.textContent = 'In the Trackwork list'; tw.title = 'Open the Trackwork panel at it';
    tw.addEventListener('click', () => { const d = $('trackwork') as HTMLDetailsElement; d.open = true; d.scrollIntoView({ block: 'nearest' }); });
    row.append(tw);
  } else if (it.kind === 'conn') {
    // (stage 6: an end connector: its kind; a joint along a track, where it is too)
    const r = design.routes[it.route], o = design.options ?? {}, def = jointDefault(o), app = canvas.appJoints()[it.route] ?? [];
    const lengths = (o.splitTrack ?? 'lengths') === 'lengths';
    const sel = document.createElement('select'); sel.setAttribute('aria-label', 'This connector is');
    const opt = (v: string, t: string, off?: string) => { const op = new Option(off ? `${t} (${off})` : t, v); op.disabled = !!off; sel.append(op); };
    if (it.end) {
      const joined = canvas.jointList().some((j) => (j.a === it.route && j.aEnd === it.end) || (j.b === it.route && j.bEnd === it.end));
      opt('connector', `${JOINT_NAMES[def]} (the design's)`); opt('peg', JOINT_NAMES.peg); opt('nopeg', JOINT_NAMES.nopeg); opt('square', `${JOINT_NAMES.square}: rails held in line by the plate only`, squareBlocked(design, canvas.jointList(), toRoutes(design), { route: it.route, end: it.end })); opt('buffer', 'Buffer stop', joined ? 'only on an end joined to nothing' : undefined);
      sel.value = endKindOf(r, it.end);
      sel.addEventListener('change', () => { const why = setEndKind(design, canvas.jointList(), it.route, it.end!, sel.value as EndKind); if (why) { canvas.say(why); soon(drawItemCard); return; } changed(true); soon(drawItemCard); });
      box.append(field('This end is', sel));
      small(`Default: ${JOINT_NAMES[def]} (Peg and clip on ballast ends, in Joints, sets it on ballast). ${((k) => (k === 'buffer' ? '' : JOINT_TIPS[k]))(connKind(design, { route: it.route, end: it.end }))} A joined end is set with the track's end it meets. It moves with its track.`);
      const reset = document.createElement('button'); reset.type = 'button'; reset.textContent = 'Reset this end'; reset.title = 'Back to the design\'s end connector';
      reset.disabled = endKindOf(r, it.end) === 'connector';
      reset.addEventListener('click', () => { setEndKind(design, canvas.jointList(), it.route, it.end!, 'connector'); changed(true); soon(drawItemCard); });
      row.append(reset);
    } else {
      const at = it.at!, L = cutLength(r), own = r.cutJoints?.find((q) => Math.abs(q.at - at) < 1e-3)?.kind;
      opt('auto', `${JOINT_NAMES[def]} (the design's)`); opt('peg', JOINT_NAMES.peg); opt('nopeg', JOINT_NAMES.nopeg); opt('square', `${JOINT_NAMES.square}: rails held in line by the plate only`, squareBlocked(design, canvas.jointList(), toRoutes(design), { route: it.route }));
      sel.value = own ?? 'auto'; sel.disabled = !lengths;
      sel.addEventListener('change', () => {
        if (it.auto) { keepJoints(r, app); }
        setCutJoint(r, at, sel.value as JointKind | 'auto'); coalesceNext = `conn:${it.route}:${at}`; changed(true);
        canvas.selectItem({ kind: 'conn', route: it.route, at }); soon(drawItemCard);
      });
      box.append(field('This joint is', sel));
      const inp = document.createElement('input'); inp.type = 'number'; inp.step = '1'; inp.min = String(CUT_MIN); inp.max = String(Math.max(CUT_MIN, Math.floor(L - CUT_MIN))); inp.value = String(at); inp.setAttribute('aria-label', 'Joint, studs from the track\'s start');
      inp.disabled = !lengths;
      inp.addEventListener('change', () => {
        const n = Math.round(Number(inp.value)), why = inp.value.trim() === '' || !Number.isFinite(n) ? 'Type how far along the joint is, studs' : moveJoint(r, at, n, app);
        if (why) { canvas.say(why); inp.value = String(at); return; }
        coalesceNext = `conn:${it.route}:move`; changed(true); canvas.selectItem({ kind: 'conn', route: it.route, at: n }); soon(drawItemCard);
      });
      box.append(field('Studs from the start', inp));
      if (!lengths) small('Locked: with Long track cut into: Print bed size, the parts are cut through, joined as Parts join with says (Joints).', true);
      else small(`Whole studs, ${CUT_MIN} to ${Math.floor(L - CUT_MIN)}, ${CUT_MIN} from the track's ends and other joints at least. An ordinary track end each side. Default kind: ${JOINT_NAMES[def]}. ${((k) => (k === 'buffer' ? '' : JOINT_TIPS[k]))(connKind(design, { route: it.route, at }))} ${it.auto ? 'The first change makes the track\'s joints yours, kept where they are (its card\'s Automatic cuts gives them back).' : 'Drag it along the track, or press an arrow key.'}`);
      row.append(del);
    }
  } else if (it.kind === 'label') {
    // (stage 6: a label: its text, size and way; the app's become one placed by hand on the first change)
    const off = labelsOff(design.options), lb = canvas.labelList().find((q) => (it.id ? q.item.id === it.id : !q.item.id && q.item.part === it.part));
    const l = it.id ? design.expert?.labels?.find((q) => q.id === it.id) : undefined;
    // (the one to change: this, or (the app's) one placed by hand where it is, made now)
    const mine = () => { const list = ((design.expert ??= {}).labels ??= []); if (it.id) return list.find((q) => q.id === it.id); if (!lb) return undefined; const id = nextLabelId(list); list.push({ id, at: lb.at, heading: lb.heading }); canvas.selectItem({ kind: 'label', id }); return list[list.length - 1]; };
    if (off) small(`Not engraved: ${off}.`, true);
    if (l?.off) {
      small('This part has no label: the app\'s was taken off here.');
      const back = document.createElement('button'); back.type = 'button'; back.textContent = 'Put the label back'; back.title = 'The app\'s label on this part again';
      back.addEventListener('click', () => { canvas.deleteItem(); });
      row.append(back);
    } else {
      const txt = document.createElement('input'); txt.type = 'text'; txt.maxLength = LABEL_TEXT_MAX; txt.value = l?.text ?? ''; txt.placeholder = lb?.text ?? 'the part\'s own'; txt.setAttribute('aria-label', 'Label text'); txt.disabled = !!off;
      txt.addEventListener('change', () => { const m = mine(); if (!m) return; const t = labelTextOf(txt.value); if (t) m.text = t; else delete m.text; coalesceNext = `label:${m.id}:text`; changed(true); soon(drawItemCard); });
      box.append(field('Text', txt));
      const cap = document.createElement('input'); cap.type = 'number'; cap.step = '0.5'; cap.min = String(LABEL_CAP[0]); cap.max = String(LABEL_CAP[1]); cap.value = l?.cap !== undefined ? String(l.cap) : ''; cap.placeholder = 'fits'; cap.setAttribute('aria-label', 'Capitals, mm'); cap.disabled = !!off;
      cap.addEventListener('change', () => { const m = mine(); if (!m) return; const n = Number(cap.value); if (cap.value.trim() === '' || !Number.isFinite(n)) delete m.cap; else m.cap = Math.min(LABEL_CAP[1], Math.max(LABEL_CAP[0], Math.round(n * 2) / 2)); coalesceNext = `label:${m.id}:cap`; changed(true); soon(drawItemCard); });
      box.append(field('Capitals, mm', cap));
      const turn = document.createElement('input'); turn.type = 'number'; turn.step = '22.5'; turn.value = String(l?.heading ?? lb?.heading ?? 0); turn.setAttribute('aria-label', 'Label turned, degrees'); turn.disabled = !!off;
      turn.addEventListener('change', () => { const m = mine(); if (!m) return; const n = Number(turn.value); if (!Number.isFinite(n)) return; m.heading = Math.round(((((n % 360) + 540) % 360) - 180) * 100) / 100; coalesceNext = `label:${m.id}:turn`; changed(true); soon(drawItemCard); });
      box.append(field('Runs at, degrees', turn));
      small(`Text: up to ${LABEL_TEXT_MAX} letters, capitals; empty: the part's own label (default). Capitals ${LABEL_CAP[0]} to ${LABEL_CAP[1]} mm; empty: as big as fits (default, up to ${LABEL_CAP[1]}). Engraved 0.9 mm into the part's flat underside, mirrored to read from below; only where all of it is over solid underside. Drag it on the plan, or press an arrow key.`);
      // (said by the last build, by where it is; else it's on no part, or the build after the last change isn't done)
      const said = l && lastBuild.warnings.find((q) => q.startsWith(`a label placed by hand at ${l.at[0].toFixed(0)}, ${l.at[1].toFixed(0)} (studs)`));
      if (said) small(`Not engraved: ${said.replace(/^.*?isn't engraved: /, '')}.`, true);
      else if (lb?.missing && !off) small('Not engraved (yet): it lies under no part, or the build isn\'t done. Put it on a track.', true);
      if (l) { const reset = document.createElement('button'); reset.type = 'button'; reset.textContent = 'Back to the app\'s label'; reset.title = 'Take this one away: the part has the app\'s own label again (where labels are on)'; reset.addEventListener('click', () => { design.expert!.labels = (design.expert?.labels ?? []).filter((q) => q.id !== l.id); tidyExpert(design); canvas.selectItem(undefined); changed(true); }); row.append(reset); }
      del.textContent = l ? 'Delete' : 'Take off'; row.append(del);
    }
  } else if (it.kind === 'ballast') {
    // (stage 7: a ballast edge: how far it reaches past the sleepers, over the whole track or a stretch; its shape at a buffer stop)
    const r = design.routes[it.route], now = edgeNow(design, it), L = cutLength(r), key = it.side === 'left' ? 'ballastLeftStuds' : 'ballastRightStuds';
    const des = design.options?.[key] ?? EDGE_DEFAULT;
    const inp = document.createElement('input'); inp.type = 'number'; inp.step = '1'; inp.min = String(EDGE_RANGE[0]); inp.max = String(EDGE_RANGE[1]); inp.value = String(now.studs);
    inp.setAttribute('aria-label', `Ballast past the sleepers, ${it.side}, studs`);
    inp.addEventListener('change', () => {
      const why = inp.value.trim() === '' ? 'Type how far past the sleepers, studs' : setEdge(design, it, Number(inp.value));
      if (why) { canvas.say(why); inp.value = String(now.studs); return; }
      coalesceNext = `edge:${it.route}:${it.side}:${it.k ?? 't'}`; changed(true); soon(drawItemCard);
    });
    box.append(field('Past the sleepers, studs', inp));
    const where = now.from === 'stretch' ? 'this stretch\'s own' : now.from === 'track' ? (it.k !== undefined ? 'the track\'s' : 'this track\'s own') : now.from === 'design' ? 'the design\'s' : 'the default';
    small(`Whole studs, ${EDGE_RANGE[0]} to ${EDGE_RANGE[1]}; default ${EDGE_DEFAULT}${des !== EDGE_DEFAULT ? ` (the design's: ${des})` : ''}. 0 is level with the sleepers' ends: never narrower. Now: ${where}. Drag the edge out or in on the plan, or press an arrow key.`);
    if (it.k !== undefined) {
      // (the stretch it's over: where, to type; the stretch's other settings are on the track's card)
      const st = r.stretches![it.k];
      const num = (which: 'from' | 'to') => {
        const n0 = document.createElement('input'); n0.type = 'number'; n0.step = '1'; n0.min = '0'; n0.max = String(Math.ceil(L)); n0.value = String(st[which]);
        n0.setAttribute('aria-label', `Stretch ${which === 'from' ? 'starts' : 'ends'}, studs`);
        n0.addEventListener('change', () => {
          const n = Math.round(Number(n0.value)), from = which === 'from' ? n : st.from, to = which === 'to' ? n : st.to;
          const why = n0.value.trim() === '' || !Number.isFinite(n) ? 'Type how far along, studs' : stretchProblem(r, from, to, it.k);
          if (why) { canvas.say(why); n0.value = String(st[which]); return; }
          st.from = from; st.to = to; r.stretches!.sort((a, b) => a.from - b.from);
          coalesceNext = `edge:${it.route}:${it.k}:${which}`; changed(true); canvas.selectItem({ kind: 'ballast', route: it.route, side: it.side, k: r.stretches!.indexOf(st) }); soon(drawItemCard);
        });
        return n0;
      };
      const pair = document.createElement('span'); pair.className = 'pair'; pair.append(num('from'), ' to ', num('to'));
      { const fl = field('Over the stretch, studs', pair); fl.classList.add('stack'); box.append(fl); }
      small(`Whole studs, 0 to ${Math.ceil(L)}, at least ${STRETCH_MIN} long, not over another stretch. A stretch is a piece of its own: the track is cut there, an ordinary track end each side.`);
    } else {
      const only = document.createElement('button'); only.type = 'button'; only.textContent = 'Change it over a stretch only';
      only.title = 'Make a stretch of this track round where you tapped (8 studs; its ends typed after), and change the edge there only. The track is cut at the stretch\'s ends: an ordinary track end each side.';
      only.addEventListener('click', () => {
        const w = canvas.pressedAt, s0 = w ? nearestAlong(r, w).s : L / 2, got = edgeStretch(r, s0);
        if ('problem' in got) { canvas.say(got.problem); return; }
        setEdge(design, { route: it.route, side: it.side, k: got.k }, now.studs);
        changed(true); canvas.selectItem({ kind: 'ballast', route: it.route, side: it.side, k: got.k }); canvas.say('A stretch made here: change its edge, and type where it starts and ends', 5000);
      });
      row.append(only);
    }
    // (its shape at a buffer stop: the one choice the app has for an edge's shape, both sides at once)
    {
      const sel = document.createElement('select'); sel.setAttribute('aria-label', 'Ballast at a buffer stop');
      const blocked = edgeShapeBlocked(design, it);
      for (const [v, t] of [['square', 'Square: cut off with the end (default)'], ['stepped', 'Stepped: carried on round the buffer stop']] as const) sel.append(new Option(t, v));
      sel.value = edgeShapeNow(design, it); sel.disabled = !!blocked;
      sel.addEventListener('change', () => { const why = setEdgeShape(design, it, sel.value as 'square' | 'stepped'); if (why) { canvas.say(why); soon(drawItemCard); return; } changed(true); soon(drawItemCard); });
      box.append(field('At a buffer stop', sel));
      small(blocked ? `Locked: ${blocked}.` : `Both sides at once, at the buffer stop${edgeBuffers(design, it).length > 1 ? 's' : ''} ${it.k !== undefined ? 'this stretch ends in' : 'this track ends in'}. Default: Square.`, !!blocked);
    }
    const reset = document.createElement('button'); reset.type = 'button'; reset.textContent = 'Reset this edge'; reset.title = it.k !== undefined ? 'The track\'s edge here again (a stretch left with nothing of its own is taken away)' : 'The design\'s edge again';
    reset.disabled = !edgeOwn(design, it);
    reset.addEventListener('click', () => {
      const got = resetEdge(design, it); changed(true);
      if (got.gone) { canvas.selectItem({ kind: 'ballast', route: it.route, side: it.side }); canvas.say('The stretch had nothing else of its own: it\'s gone, the track is one piece there again'); }
      soon(drawItemCard);
    });
    row.append(reset, showCard(it.route, 'Bed and underside'));
  } else if (it.kind === 'studsoff') {
    // (stage 7: a stud-off area: by hand, where and how big (whole studs); the app's, why it stays)
    const a = it.id ? design.expert?.studsOff?.find((q) => q.id === it.id) : undefined;
    if (!a) {
      small(APP_AREA_WHY);
      const app = canvas.appAreaList().find((q) => q.key === it.app);
      const more = document.createElement('button'); more.type = 'button'; more.textContent = 'Clear more round it'; more.title = 'Add a stud-off area of your own over this one and a stud round it: then drag it or its corners';
      more.disabled = !app;
      more.addEventListener('click', () => {
        if (!app) return;
        const list = ((design.expert ??= {}).studsOff ??= []), id = nextAreaId(list), b = { id, ...appAreaBox(app) };
        const why = areaProblem(b);
        if (why) { canvas.say(why); return; }
        list.push(b); changed(true); canvas.selectItem({ kind: 'studsoff', id });
      });
      row.append(more);
    } else {
      const num = (k: 'x0' | 'y0' | 'w' | 'h', label: string) => {
        const n0 = document.createElement('input'); n0.type = 'number'; n0.step = '1';
        if (k === 'w' || k === 'h') { n0.min = String(AREA_SIDE[0]); n0.max = String(AREA_SIDE[1]); }
        n0.value = String(k === 'w' ? a.x1 - a.x0 : k === 'h' ? a.y1 - a.y0 : a[k]); n0.setAttribute('aria-label', label);
        n0.addEventListener('change', () => {
          const n = Number(n0.value), w0 = a.x1 - a.x0, h0 = a.y1 - a.y0;
          const to = k === 'x0' ? { ...a, x0: n, x1: n + w0 } : k === 'y0' ? { ...a, y0: n, y1: n + h0 } : k === 'w' ? { ...a, x1: a.x0 + n } : { ...a, y1: a.y0 + n };
          const why = n0.value.trim() === '' || !Number.isFinite(n) ? 'Type a number of studs' : areaProblem(to);
          if (why) { canvas.say(why); soon(drawItemCard); return; }
          Object.assign(a, to); coalesceNext = `area:${a.id}:${k}`; changed(true); soon(drawItemCard);
        });
        return n0;
      };
      const at = document.createElement('span'); at.className = 'pair'; at.append(num('x0', 'Stud-off area, left side x, studs'), ', ', num('y0', 'Stud-off area, near side y, studs'));
      box.append(field('Corner x, y', at));
      const size = document.createElement('span'); size.className = 'pair'; size.append(num('w', 'Stud-off area, studs across'), ' by ', num('h', 'Stud-off area, studs up'));
      box.append(field('Size, studs', size));
      small(`Whole studs on the plan, so no stud is ever cut: each is all in (left off) or all out. Size ${AREA_SIDE[0]} to ${AREA_SIDE[1]} studs each way; a new one is ${AREA_NEW} by ${AREA_NEW}. No stud stands on a part's top inside it: on the bed, sleepers, ties or end connectors. Drag it or a corner, or press an arrow key.`);
      row.append(del);
    }
  } else if (it.kind === 'joint') {
    const sj = canvas.jointSelected();
    for (const j of jointsOf(it, js)) small(`${jointWhere(design, j)}, at ${+j.at[0].toFixed(1)}, ${+j.at[1].toFixed(1)} (studs): ${j.apart ? 'taken apart (each moves on its own)' : 'joined (they move together)'}.`);
    if (sj?.joined) { const b = document.createElement('button'); b.type = 'button'; b.textContent = 'Take apart'; b.title = `Take ${sj.names} apart here: they still touch, but each moves and is reshaped on its own`; b.addEventListener('click', () => canvas.takeApart(true)); row.append(b); }
    if (sj?.apart) { const b = document.createElement('button'); b.type = 'button'; b.textContent = 'Join'; b.title = `Join ${sj.names} again: they move together`; b.addEventListener('click', () => canvas.takeApart(false)); row.append(b); }
  }
  box.append(row);
  // (what it is to the app: made by hand, nothing automatic to go back to; a sleeper the app lays, edited or not; a joint)
  const status = it.kind === 'sleeper' ? (it.add ? 'Added by hand: Remove takes it away again.' : sleeperEditAt(design.routes[it.route], it) >= 0 ? 'Edited by hand: Reset puts it back as the app lays it.' : 'Laid by the app: change anything to make it yours.')
    : it.kind === 'joint' ? 'Worked out from where the tracks meet.'
    : it.kind === 'free' ? 'Made by hand: Delete takes it away (Undo brings it back).'
    : it.kind === 'conn' ? (it.end ? (endKindOf(design.routes[it.route], it.end) !== 'connector' ? 'Set by hand: Reset this end gives the design\'s back.' : 'The design\'s end connector: change its kind to make it yours.') : it.auto ? 'Worked out by the app: change anything to make it yours.' : (design.routes[it.route]?.cutJoints ?? []).some((q) => Math.abs(q.at - it.at!) < 1e-3) ? 'A hand cut with a kind of its own: the design\'s kind on its card gives it back.' : 'A hand cut: Delete takes it out; the track card\'s Automatic cuts gives the joints back to the app.')
    : it.kind === 'ballast' ? (edgeOwn(design, it) ? 'Set by hand: Reset this edge gives back what\'s over it.' : 'As the track has it: change it to make it this one\'s own.')
    : it.kind === 'studsoff' ? (it.id ? 'Made by hand: Delete takes it away (Undo brings it back).' : 'The app\'s: kept for the points\' moving parts.')
    : it.kind === 'label' ? (it.id ? (design.expert?.labels?.find((q) => q.id === it.id)?.off ? 'Taken off by hand: Put the label back.' : 'Placed by hand: Back to the app\'s label gives the part its own again.') : 'Placed by the app: change anything to make it yours.')
    : it.kind === 'run' ? ((design.routes[it.route]?.railEdits?.out ?? []).some((q) => q.side === it.side) ? (it.out ? `Taken out by hand: Put the rail back, or Reset the ${it.side} rail.` : `Edited by hand: Reset the ${it.side} rail gives it back to the app.`) : 'Laid by the app: change anything to make it yours.')
    : it.kind === 'tw' && it.blade !== undefined ? ((design.trackwork?.points?.[it.key]?.bladeHeel?.[it.blade] ?? 0) > 0 ? 'Edited by hand: Reset this blade puts it back as worked out.' : 'Worked out by the app: change anything to make it yours.')
    : it.kind === 'tw' ? (isEdit((design.trackwork?.[it.tw] as Record<string, unknown> | undefined)?.[it.key]) ? 'Edited by hand: Reset this puts it back as the app works it out.' : 'Worked out by the app: change anything to make it yours.')
    : 'Made by hand: Delete takes it away (Undo brings it back).';
  inspectorFinish(box, status);
}
const drawItemCard = () => keepingFocus($('itemcard'), renderItemCard);
/**
 * The inspector's common parts, after a kind's own fields: − and + beside each number (a step each, as the arrow
 * keys in the box: kept to its range), a line saying whether it's the app's or by hand, and Done at the end.
 */
function inspectorFinish(box: HTMLElement, status: string) {
  for (const inp of box.querySelectorAll<HTMLInputElement>('input[type=number]')) {
    if (!inp.closest('.stepper')) stepped(inp, inp.closest('label') ?? undefined);
  }
  const st = document.createElement('div'); st.className = 'istatus'; st.textContent = status;
  box.querySelector(':scope > b')?.after(st);
  const done = document.createElement('button'); done.type = 'button'; done.className = 'idone'; done.textContent = 'Done'; done.title = 'Let go of it (Esc): the plan as it is';
  done.addEventListener('click', () => canvas.selectItem(undefined));
  (box.querySelector(':scope > .row:last-of-type') ?? box).append(done);
}
/** (the selection bar is set up further down: drawn with the forms only once it is) */
let selbarReady = false;

/** A line saying what is there that only the expert tools show, with Show to turn them on. */
function byHandRow(text: string): HTMLElement {
  const row = document.createElement('div'); row.className = 'byhand';
  const t = document.createElement('span'); t.textContent = text;
  const b = document.createElement('button'); b.type = 'button'; b.textContent = 'Show'; b.title = 'Show the expert tools: cuts, cut paths, stretches and a track\'s own settings, on the plan and in the cards';
  b.addEventListener('click', () => setExpert(true));
  row.append(t, b);
  return row;
}
/** The expert tools shown or hidden (remembered): the plan picks cuts and stretches only when shown, and the cards have their sections. */
function setExpert(on: boolean) {
  expertTools = on;
  try { localStorage.setItem('btd-expert', on ? '1' : '0'); } catch { /* fine */ }
  canvas.expert = on;
  if (!on) canvas.stopExpert();
  syncExpert(); render(); updateSelbar(); updateLegend(); canvas.draw();
}
function syncExpert() {
  const b = $('expert-toggle');
  $('pick-row').hidden = !expertTools; $('loop-row').hidden = !expertTools; $('dim-plain').hidden = !expertTools; $('layers').hidden = !expertTools;
  b.classList.toggle('on', expertTools); b.setAttribute('aria-pressed', String(expertTools));
  b.title = expertTools ? 'The expert tools are shown: cuts across a track, cut paths, stretches and a track\'s own settings, on the plan and in the cards. Click to hide them: nothing in the design changes.'
    : 'Show the expert tools: cut a track where you choose, draw cut paths, give a track or a stretch of it its own settings. Hidden, the design is built the same, and a track that has any of these says so on its card.';
}
function render() { keepingFocus(document.querySelector('aside')!, drawForms); }
function drawForms() {
  drawItemCard(); if (selbarReady) updateSelbar();
  renderTables(); renderCutPaths(); renderPalette(); renderCircle();
  // (the rows go: no piece left picked out by one that's gone)
  canvas.highlightSeg = undefined;
  routesEl.replaceChildren();
  sideTitle();
  $('empty').hidden = design.routes.length > 0;
  if (!design.routes.length) {
    const e = document.createElement('div'); e.className = 'empty';
    e.textContent = 'No track yet. Draw on the grid, pick a template, or add one by numbers.';
    routesEl.append(e);
  }
  design.routes.forEach((r, i) => routesEl.append(makeCard(r, i)));
}
/** A route's or table's Locked tick: locked, it can be selected and copied but not moved, reshaped, mirrored, turned or deleted. */
function lockToggle(x: { locked?: boolean }): HTMLElement {
  const lab = document.createElement('label'); lab.className = 'lockrow';
  const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = x.locked === true;
  cb.addEventListener('change', () => { setLocked(x, cb.checked); changed(true); });
  lab.title = 'Locked: it can be selected and copied, but not moved, reshaped, mirrored, turned or deleted until you untick this.';
  lab.append(cb, ' Locked, so it can\'t be moved or changed');
  return lab;
}
/** Why a control is greyed out, in the open under it (a tip alone isn't seen on a touch screen). */
function lockNote(why: string, lead = 'Locked: '): HTMLElement {
  const n = document.createElement('small'); n.className = 'desc'; n.style.color = 'var(--warn)'; n.textContent = `${lead}${why}.`; return n;
}
/** The choices that can't be picked now, each reason said once with the choices it greys out (cur: the choice in use, never one). */
function notNow(choices: OptChoice[] | undefined, cur: string, c: OptCtx): HTMLElement[] {
  const by = new Map<string, string[]>();
  for (const ch of choices ?? []) { const no = ch.no?.(c); if (no && ch.v !== cur) by.set(no, [...(by.get(no) ?? []), ch.t]); }
  return [...by].map(([why, names]) => lockNote(why, `Can't be picked now: ${names.join('; ')}. Why: `));
}
/**
 * One setting the design has a default for and a track can override: a number field (empty: the default), which one is in force said under it,
 * and a button to go back to the default. (The pattern for any setting a track can carry itself.)
 */
function overrideRow(o: { label: string; cur: number | undefined; def: number; defWhere: string; range: Range; step: number; help: string; locked?: string; quiet?: boolean; set: (v: number | undefined) => void }): HTMLElement {
  const wrap = document.createElement('div');
  const inp = document.createElement('input'); inp.type = 'number'; inp.step = String(o.step); inp.min = String(o.range[0]); inp.max = String(o.range[1]);
  inp.value = o.cur === undefined ? '' : String(o.cur); inp.placeholder = String(o.def); inp.disabled = !!o.locked;
  inp.title = `${o.help} ${rangeText(o.range)}`;
  inp.addEventListener('change', () => { const n = Number(inp.value); if (inp.value.trim() === '' || !Number.isFinite(n)) o.set(undefined); else o.set(n); });
  const note = document.createElement('small'); note.className = 'desc';
  if (o.locked) { note.style.color = 'var(--warn)'; note.textContent = `Locked: ${o.locked}.`; }
  else { note.style.color = 'var(--muted)'; note.textContent = o.cur === undefined ? `Design default: ${o.def} (${o.defWhere}). Type a number to give this track its own.` : `This track: ${o.cur}. Design default: ${o.def} (${o.defWhere}).`; }
  wrap.append(field(o.label, inp));
  // (quiet: why it's locked is said once over it, as for a track that takes another's settings)
  if (!(o.quiet && o.locked)) wrap.append(note);
  if (o.cur !== undefined && !o.locked) { const b = btn('Use the design default', () => o.set(undefined), `Go back to the design default, ${o.def}`); b.className = 'rreset'; wrap.append(b); }
  return wrap;
}
/**
 * (expert) One setting a track can have of its own (DRoute.own), as the Gauge row: a choice whose first entry is the
 * design's ("Design default: Solid bed"), or a number field (empty: the design's); with its own, the design's is said
 * under it, with Use the design default. A value set to the design's is no setting of its own (left out). Greyed, with
 * why, where it can't apply (as in Settings), or where the track is one part with another whose settings it takes.
 */
function ownRow(r: DRoute, i: number, key: RouteKey): HTMLElement {
  const f = OPTION_FORM.flatMap((sec) => sec.fields).find((x) => x.key === key)!;
  const where = whereSet(key);
  // (a setting neither the design nor the defaults say, OWN_UNSET: what it is then)
  const dop = { ...OWN_UNSET, ...designOptions(design) } as PieceOptions, o = { ...OWN_UNSET, ...inForce(design, i) } as PieceOptions, cur = r.own?.[key];
  const from = (PART_KEYS as readonly string[]).includes(key) && hasPartOwn(design) ? partGroups(design).takes[i] : undefined;
  const c: OptCtx = { o, ballast: o.ballast !== 'none', fdb: o.mechStyle !== 'tines', switches: switchesNow() };
  // (taken from another track (one part): said once, at the top of the section, not on every row)
  const locked = from !== undefined ? `one part with ${design.routes[from].name}, so it takes ${design.routes[from].name}'s`
    : key === 'legoTrack' ? (o.splitTrack !== 'lengths' ? 'only with Long track cut into: Track pieces' : routeGaugeStuds(design, r) !== 4 ? 'LEGO track is 4 studs between the rails: this track\'s gauge isn\'t 4' : undefined)
    : f.off?.(c);
  const set = (v: string | number | boolean | undefined) => {
    // (the design's value is no setting of its own: left out, so the card stays the design's)
    const own = { ...r.own };
    if (v === undefined || v === dop[key]) delete own[key]; else (own as Record<string, unknown>)[key] = v;
    if (Object.keys(own).length) r.own = own; else delete r.own;
    changed(true); render();
  };
  // (a tick box of the panel's: On or Off here, the design's first)
  const check = OWN_CHECKS.includes(key), choices = check ? [{ v: 'true', t: 'On' }, { v: 'false', t: 'Off' }] as NonNullable<typeof f.choices> : f.choices;
  const show = (v: unknown) => choices?.find((ch) => ch.v === String(v))?.t ?? String(v);
  const range = OWN_RANGES[key];
  // (a number kept in other units than the panel shows, OWN_SCALE: shown and typed in the panel's)
  const sc = OWN_SCALE[key] ?? 1, shown = (v: number) => Math.round((v / sc) * 100) / 100;
  if (range) return overrideRow({ label: f.label, cur: cur === undefined ? undefined : shown(cur as number), def: shown(dop[key] as number), defWhere: where, range: [range.min, range.max, shown(dop[key] as number)], step: range.step, help: f.help ?? f.label, locked, quiet: from !== undefined, set: (v) => set(v === undefined ? undefined : clamp(range.step >= 1 ? Math.round(v) : v, [range.min, range.max, 0]) * sc) });
  const wrap = document.createElement('div');
  if (OWN_TEXTS.includes(key)) {
    // (text: empty is the design's)
    const inp = document.createElement('input'); inp.type = 'text'; inp.maxLength = OWN_TEXT_MAX; inp.value = from !== undefined ? String(o[key] ?? '') : cur === undefined ? '' : String(cur); inp.placeholder = String(dop[key] ?? '') || 'none'; inp.disabled = !!locked;
    inp.title = `${f.help ?? f.label} Up to ${OWN_TEXT_MAX} characters. Empty: the design default (${where}).`;
    inp.addEventListener('change', () => set(inp.value.trim() === '' ? undefined : inp.value.slice(0, OWN_TEXT_MAX)));
    const fl = field(f.label, inp); fl.classList.add('stack'); wrap.append(fl);
    const n = document.createElement('small'); n.className = 'desc'; n.style.color = locked && from === undefined ? 'var(--warn)' : 'var(--muted)';
    n.textContent = locked && from === undefined ? `Locked: ${locked}.` : cur !== undefined ? `This track's own. Design default: ${String(dop[key] ?? '') || 'none'} (${where}).` : `Design default: ${String(dop[key] ?? '') || 'none'} (${where}). Type a text to give this track its own.`;
    if (!(locked && from !== undefined)) wrap.append(n);
    if (cur !== undefined) { const b = document.createElement('button'); b.type = 'button'; b.textContent = locked ? 'Take off its own' : 'Use the design default'; b.className = 'rreset'; b.title = 'Go back to the design default'; b.addEventListener('click', () => set(undefined)); wrap.append(b); }
    return wrap;
  }
  const sel = document.createElement('select');
  sel.append(new Option(`Design default: ${show(dop[key])}`, ''));
  for (const ch of choices ?? []) {
    const op = new Option(ch.t, ch.v), no = ch.no?.(c);
    op.title = [ch.tip, ch.con && `Drawback: ${ch.con}`, no && `Not here: ${no}.`].filter(Boolean).join(' ');
    if (no && String(cur) !== ch.v) op.disabled = true;
    sel.append(op);
  }
  sel.value = from !== undefined ? String(o[key]) : cur === undefined ? '' : String(cur);
  sel.disabled = !!locked;
  sel.title = `${f.help ?? f.label} The design default is in ${where}; a choice here is this track's own.`;
  sel.addEventListener('change', () => set(sel.value === '' ? undefined : check ? sel.value === 'true' : f.numeric ? Number(sel.value) : sel.value));
  const fl = field(f.label, sel); fl.classList.add('stack'); wrap.append(fl);
  if (!locked) wrap.append(...notNow(choices, String(cur), c));
  const note = (text: string, warn = false) => { const n = document.createElement('small'); n.className = 'desc'; n.style.color = warn ? 'var(--warn)' : 'var(--muted)'; n.textContent = text; wrap.append(n); };
  if (locked && from === undefined) note(`Locked: ${locked}.`, true);
  if (cur !== undefined && !locked) {
    note(`This track's own. Design default: ${show(dop[key])} (${where}).`);
    const b = document.createElement('button'); b.type = 'button'; b.textContent = 'Use the design default'; b.className = 'rreset'; b.title = `Go back to the design default, ${show(dop[key])}`;
    b.addEventListener('click', () => set(undefined)); wrap.append(b);
  } else if (cur !== undefined) {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = 'Take off its own'; b.className = 'rreset'; b.title = `This track has its own ${f.label} (${show(cur)}), not used: ${locked}`;
    b.addEventListener('click', () => set(undefined)); wrap.append(b);
  }
  return wrap;
}
/** (expert) A route card's Bed and underside: its own settings for those, the one-part rule said where it applies, and what it has that isn't used. */
function bedSection(box: HTMLElement, r: DRoute, i: number) {
  const small = (text: string, warn = false) => { const n = document.createElement('small'); n.className = 'desc'; n.style.color = warn ? 'var(--warn)' : 'var(--muted)'; n.textContent = text; box.append(n); };
  small('The design\'s settings unless this track has its own. Tracks that are one part (points, a crossing, or side by side) share them: the first with its own wins.');
  const pg = hasPartOwn(design) ? partGroups(design) : undefined, from = pg?.takes[i];
  if (from !== undefined) small(`Locked: one part with ${design.routes[from].name} (points, a crossing, or side by side), so it takes ${design.routes[from].name}'s settings here. Set them on that track's card.`, true);
  const mine = pg ? pg.takes.flatMap((t, j) => (t === i ? [design.routes[j].name] : [])) : [];
  if (mine.length) small(`${mine.join(', ')} ${mine.length > 1 ? 'are' : 'is'} one part with this track and take${mine.length > 1 ? '' : 's'} its settings here.`);
  for (const q of ignoredOwn(r)) small(`Its own ${q.key} isn't used: ${q.why}.`, true);
  // (its end where points begin: those studs are the points', said)
  { const sx = expandStretches(design), n = sx.toe.filter((t, k) => t && sx.of[k] === i).length;
    if (n) small(`Points begin on ${n > 1 ? 'both its ends' : 'its end'}: its last ${TOE_STUB} studs there are built as part of the points, with their settings (an end connector has no room at their toe). Its own start an ordinary track end before them.`); }
  for (const key of BED_KEYS) box.append(ownRow(r, i, key));
  stretchList(box, r, i);
}
/**
 * (expert) A track's own settings kept beside what they're about (cardsections.ts moreGroups): a buffer stop's in Ends, check
 * rails' in Rails, what raised track stands on in Height and grade, labels' in Labels. Under a heading (title), with the
 * one-part rule as Bed and underside's; nothing where the track has no use for them.
 */
function moreRows(box: HTMLElement, r: DRoute, i: number, g: keyof typeof MORE_KEYS, title?: string) {
  if (!expertTools || isMono(r) || !moreGroups(r).includes(g)) return;
  const small = (text: string, warn = false) => { const n = document.createElement('small'); n.className = 'desc'; n.style.color = warn ? 'var(--warn)' : 'var(--muted)'; n.textContent = text; box.append(n); };
  if (title) { const h = document.createElement('div'); h.className = 'rsub'; h.textContent = title; h.style.cssText = 'font-weight:600;margin-top:8px'; box.append(h); }
  if (g === 'check') small('Where other track crosses this one, and its check rails opposite a frog.');
  if (g === 'labels') {
    // (labels can't be on this track: one line, not four greyed rows)
    const o = { ...OWN_UNSET, ...inForce(design, i) } as PieceOptions;
    if (!(o.ballast !== 'none' && o.bottomStyle === 'float')) { small('Labels go only on a flat underside: set Ballast layers to 1 or 2 and Ballast underside to Flat (Bed and underside, or Settings).'); return; }
  }
  const from = hasPartOwn(design) ? partGroups(design).takes[i] : undefined;
  if (from !== undefined) small(`Locked: one part with ${design.routes[from].name}, so it takes ${design.routes[from].name}'s settings here. Set them on that track's card.`, true);
  else small('The design\'s settings unless this track has its own. Tracks that are one part share them.');
  for (const key of MORE_KEYS[g]) box.append(ownRow(r, i, key));
}
/**
 * (expert) One setting of a stretch (DRoute.stretches): a choice whose first entry is the track's ("As the track: Sleepers"),
 * or a number field (empty: the track's). Greyed, with why, where it can't apply (as in Settings).
 */
function stretchRow(r: DRoute, i: number, st: Stretch, k: number, key: RouteKey): HTMLElement {
  const f = OPTION_FORM.flatMap((sec) => sec.fields).find((x) => x.key === key)!;
  const tr = { ...OWN_UNSET, ...inForce(design, i) } as PieceOptions, o = { ...tr, ...st.own }, cur = st.own[key];
  const c: OptCtx = { o, ballast: o.ballast !== 'none', fdb: o.mechStyle !== 'tines', switches: switchesNow() };
  const locked = f.off?.(c);
  const set = (v: string | number | undefined) => {
    // (the track's value is no setting of the stretch's own: left out)
    if (v === undefined || v === tr[key]) delete st.own[key]; else (st.own as Record<string, unknown>)[key] = v;
    coalesceNext = `stretch:${i}:${k}:${key}`; changed(true); render();
  };
  const show = (v: unknown) => f.choices?.find((ch) => ch.v === String(v))?.t ?? String(v);
  const wrap = document.createElement('div'), range = OWN_RANGES[key];
  let ctl: HTMLInputElement | HTMLSelectElement;
  if (range) {
    const inp = document.createElement('input'); inp.type = 'number'; inp.step = String(range.step); inp.min = String(range.min); inp.max = String(range.max);
    inp.value = cur === undefined ? '' : String(cur); inp.placeholder = String(tr[key]);
    inp.title = `${f.help ?? f.label} Range ${range.min} to ${range.max}. Empty: as the track, ${tr[key]}.`;
    inp.addEventListener('change', () => { const n = Number(inp.value); set(inp.value.trim() === '' || !Number.isFinite(n) ? undefined : clamp(range.step >= 1 ? Math.round(n) : n, [range.min, range.max, 0])); });
    ctl = inp;
  } else {
    const sel = document.createElement('select');
    sel.append(new Option(`As the track: ${show(tr[key])}`, ''));
    for (const ch of f.choices ?? []) {
      const op = new Option(ch.t, ch.v), no = ch.no?.(c);
      op.title = [ch.tip, ch.con && `Drawback: ${ch.con}`, no && `Not here: ${no}.`].filter(Boolean).join(' ');
      if (no && String(cur) !== ch.v) op.disabled = true;
      sel.append(op);
    }
    sel.value = cur === undefined ? '' : String(cur);
    sel.title = `${f.help ?? f.label} A choice here is this stretch's own, over the track's.`;
    sel.addEventListener('change', () => set(sel.value === '' ? undefined : f.numeric ? Number(sel.value) : sel.value));
    ctl = sel;
  }
  ctl.disabled = !!locked;
  const fl = field(f.label, ctl); fl.classList.add('stack'); wrap.append(fl);
  if (locked) { const n = document.createElement('small'); n.className = 'desc'; n.style.color = 'var(--warn)'; n.textContent = `Locked: ${locked}.`; wrap.append(n); }
  else wrap.append(...notNow(f.choices, String(cur), c));
  return wrap;
}
/**
 * (expert) A route card's stretches with settings of their own: each from and to (whole studs from the track's
 * start) and its settings over the track's; the ones no longer on the track said so; Add a stretch.
 */
function stretchList(box: HTMLElement, r: DRoute, i: number) {
  const L = cutLength(r), small = (text: string, warn = false) => { const n = document.createElement('small'); n.className = 'desc'; n.style.color = warn ? 'var(--warn)' : 'var(--muted)'; n.textContent = text; box.append(n); };
  const head = document.createElement('div'); head.className = 'rsub'; head.textContent = 'Stretches with their own'; head.style.cssText = 'font-weight:600;margin-top:8px'; box.append(head);
  small(`A stretch of this track, from and to in whole studs from its start (0 to ${+L.toFixed(1)}), at least ${STRETCH_MIN} long, with its own settings over the track's. On the plan: click a stretch of the selected track to select it, drag it or its ends along the track. The track is cut at a stretch's ends: an ordinary track end each side. Ballast lifts the track a plate (3.2 mm), with two layers, two plates: put plates under the track beside it.`);
  const lost = new Set(lostStretches(r).map((s) => s.from)), live = liveStretches(r);
  (r.stretches ?? []).forEach((st, k) => {
    const num = (which: 'from' | 'to') => {
      const inp = document.createElement('input'); inp.type = 'number'; inp.step = '1'; inp.min = '0'; inp.max = String(Math.ceil(L)); inp.value = String(st[which]); inp.style.cssText = 'flex:1 1 0;min-width:0';
      inp.title = `Where stretch ${k + 1} ${which === 'from' ? 'starts' : 'ends'}, studs from the track's start. Range 0 to ${Math.ceil(L)}.`;
      inp.setAttribute('aria-label', `Stretch ${k + 1} ${which}`);
      inp.addEventListener('change', () => {
        const n = Math.round(Number(inp.value)), from = which === 'from' ? n : st.from, to = which === 'to' ? n : st.to;
        const why = inp.value.trim() === '' || !Number.isFinite(n) ? 'Type how far along, studs' : stretchProblem(r, from, to, k);
        if (why) { canvas.say(why); inp.value = String(st[which]); return; }
        st.from = from; st.to = to; r.stretches!.sort((a, b) => a.from - b.from);
        coalesceNext = `stretch:${i}:${k}:${which}`; changed(); soon(render);
      });
      return inp;
    };
    const pair = document.createElement('span'); pair.style.cssText = 'display:flex;gap:4px;align-items:center';
    const out = btn('✕', () => { r.stretches!.splice(k, 1); if (!r.stretches!.length) delete r.stretches; if (canvas.selItem?.kind === 'stretch') canvas.selectItem(undefined); }, 'Take this stretch out: the track\'s settings there again'); out.style.cssText = 'flex:none;width:auto;padding:2px 8px'; out.setAttribute('aria-label', `Take stretch ${k + 1} out`);
    pair.append(num('from'), ' to ', num('to'), out);
    // (the two fields and the ✕ on a line of their own, under the name: room for three figures each; the one selected on the plan picked out)
    { const fl = field(`Stretch ${k + 1}, studs from the start`, pair); fl.classList.add('stack'); const si = canvas?.selItem; if (si?.kind === 'stretch' && si.route === i && si.k === k) fl.style.cssText = 'box-shadow:-3px 0 0 #e8892b;padding-left:6px'; box.append(fl); }
    const as = live.find((s) => s.from < st.to && s.to > st.from);
    if (lost.has(st.from) || !as) small(`Stretch ${k + 1} is past the end of the track (${+L.toFixed(1)} studs long): it isn't built.`, true);
    else if (as.from !== st.from || as.to !== st.to) small(`Built from ${as.from} to ${+as.to.toFixed(1)}: no piece under ${STRETCH_MIN} studs is left beside it.`);
    for (const key of STRETCH_KEYS) box.append(stretchRow(r, i, st, k, key));
  });
  const add = document.createElement('button'); add.type = 'button'; add.textContent = 'Add a stretch…'; add.className = 'rreset';
  add.title = 'Then press on this track on the plan where the stretch starts and drag along it to where it ends (whole studs; Esc cancels). After that, set what it has here.';
  add.addEventListener('click', () => { canvas.setSelection([i]); canvas.stretchHere(); add.blur(); });
  box.append(add);
}
/**
 * (expert) One sleeper's controls (its card, and its row in its track's Sleepers section): moved along, longer each
 * side, square to the grid on a curve, its studs, taken out; Reset puts it back as the app lays it. Each change is
 * checked (sleeperedits.ts sleeperProblem): what can't be is said and not made.
 */
function sleeperControls(box: HTMLElement, item: { route: number; at: number; add?: true }, selected = false) {
  const r = design.routes[item.route], lay = canvas.sleeperLay(item.route), e = sleeperEditOf(r, item), has = sleeperEditAt(r, item) >= 0;
  const small = (text: string, warn = false) => { const n = document.createElement('small'); n.className = 'desc'; n.style.color = warn ? 'var(--warn)' : 'var(--muted)'; n.textContent = text; box.append(n); };
  const apply = (next: SleeperEdit | undefined, tag: string) => {
    const why = canvas.setSleeper(item, next);
    if (why) { canvas.say(why); soon(render); soon(drawItemCard); return; }
    // (an added one reset is gone: nothing of it left to select)
    if (!next && item.add && canvas.selItem?.kind === 'sleeper') canvas.selectItem(undefined);
    coalesceNext = `sleeper:${item.route}:${item.at}:${tag}`; changed(true); soon(drawItemCard);
  };
  if (!lay) { small('Locked: this track has no separate sleepers here (it is on ballast or a solid bed: its card › Bed and underside).', true); return; }
  const num = (label: string, key: 'move' | 'left' | 'right', min: number, max: number, step: number, tip: string) => {
    const inp = document.createElement('input'); inp.type = 'number'; inp.step = String(step); inp.min = String(min); inp.max = String(max); inp.value = String(e[key] ?? 0); inp.disabled = !!e.off;
    inp.title = `${tip} Range ${min} to ${max}, default 0.`; inp.setAttribute('aria-label', `Sleeper at ${item.at}: ${label}`);
    inp.addEventListener('change', () => {
      const n = Number(inp.value), v = Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n / step) * step)) : 0, { [key]: _was, ...rest } = e;
      apply({ ...rest, ...(v && { [key]: v }) }, key);
    });
    const f = field(label, inp); f.append(rangeNote(`${min} to ${max}, default 0`)); f.classList.add('stack'); box.append(f);
  };
  num('Moved along, studs', 'move', -SLEEPER_MOVE, SLEEPER_MOVE, lay.whole ? 1 : 0.25, lay.whole ? 'Towards the track\'s end (+) or start (−), whole studs: the underside is lined up with the baseplate.' : 'Towards the track\'s end (+) or start (−), any quarter stud: the underside is lined up with the track.');
  num('Longer on the left, studs', 'left', 0, SLEEPER_LONG, 1, 'Whole studs past the sleeper\'s end, on the left facing from the track\'s start.');
  num('Longer on the right, studs', 'right', 0, SLEEPER_LONG, 1, 'Whole studs past the sleeper\'s end, on the right facing from the track\'s start.');
  {
    const sel = document.createElement('select'), curve = curvedAt(r, item.at);
    sel.append(new Option('Square to the track (a fan round the curve)', ''), new Option('Square to the stud grid', 'square'));
    sel.value = e.turn ?? ''; sel.disabled = !!e.off || (!curve && !e.turn);
    sel.title = curve ? 'How the sleeper lies on the curve. Square to the stud grid: turned to the grid\'s nearest way and put on its lines, so its studs line up with the baseplate. Drawback: the rails cross it at a slant.' : 'The track is straight here: its sleepers are square to it';
    sel.addEventListener('change', () => { const { turn: _t, ...rest } = e; apply({ ...rest, ...(sel.value === 'square' && { turn: 'square' as const }) }, 'turn'); });
    const fl = field('On a curve', sel); fl.classList.add('stack'); box.append(fl);
    if (!curve && !e.turn) small('Locked: the track is straight here.');
  }
  const check = (label: string, on: boolean, tip: string, set: (v: boolean) => void, off = false) => {
    const l = document.createElement('label'); l.className = 'lockrow'; const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = on; cb.disabled = off; l.title = tip;
    cb.addEventListener('change', () => set(cb.checked)); l.append(cb, ` ${label}`); box.append(l);
  };
  check('Studs on it', e.studs !== false, 'Off: the sleeper is bare, no studs on top.', (v) => { const { studs: _s, ...rest } = e; apply({ ...rest, ...(!v && { studs: false as const }) }, 'studs'); }, !!e.off);
  if (!item.add) check('Taken out', !!e.off, `No sleeper here. The rails span at most ${SPAN_MAX} studs.`, (v) => { const { off: _o, ...rest } = e; apply(v ? { at: item.at, off: true } : rest, 'off'); });
  if (has || selected) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'rreset'; b.textContent = item.add ? 'Remove this sleeper' : 'Reset this sleeper'; b.disabled = !has;
    b.title = !has ? 'As the app lays it already' : item.add ? 'Take this added sleeper out again' : 'Take this edit off: the sleeper as the app lays it again';
    b.addEventListener('click', () => apply(undefined, 'reset')); box.append(b);
  }
}
/**
 * (expert) A route card's Sleepers: its sleepers edited by hand (each with its controls and Reset), Add a sleeper,
 * Automatic sleepers; and the stretches it shares its sleepers along with the track beside.
 */
function sleepersSection(box: HTMLElement, r: DRoute, i: number) {
  const L = cutLength(r), lay = canvas?.sleeperLay(i), small = (text: string, warn = false) => { const n = document.createElement('small'); n.className = 'desc'; n.style.color = warn ? 'var(--warn)' : 'var(--muted)'; n.textContent = text; box.append(n); };
  small(`Each sleeper can be moved along, taken out, made longer on a side, laid square to the stud grid on a curve, or left without studs; and more added. On the plan: set Clicks pick to Sleepers, then click one and drag it, or press Delete. The rails span at most ${SPAN_MAX} studs.`);
  if (!lay) small('Locked: this track has no separate sleepers (it is on ballast or a solid bed: Bed and underside). Edits kept here aren\'t made.', true);
  const si = canvas?.selItem;
  (r.sleeperEdits ?? []).forEach((e, k) => {
    const head = document.createElement('div'); head.className = 'rsub'; head.style.cssText = `font-weight:600;margin-top:8px${si?.kind === 'sleeper' && si.route === i && sleeperEditAt(r, si) === k ? ';box-shadow:-3px 0 0 #e8892b;padding-left:6px' : ''}`;
    head.textContent = `Sleeper ${+e.at.toFixed(2)} studs along: ${sleeperEditText(e)}`; box.append(head);
    sleeperControls(box, { route: i, at: e.at, ...(e.add && { add: true as const }) });
  });
  const row = document.createElement('div'); row.className = 'row';
  const addB = document.createElement('button'); addB.type = 'button'; addB.textContent = 'Add a sleeper…'; addB.disabled = !lay;
  addB.title = lay ? 'Then click on this track where one more sleeper goes (Esc cancels).' : 'This track has no separate sleepers';
  addB.addEventListener('click', () => { canvas.setSelection([i]); canvas.sleeperHere(); addB.blur(); });
  const auto = btn('Automatic sleepers', () => { delete r.sleeperEdits; if (canvas.selItem?.kind === 'sleeper') canvas.selectItem(undefined); }, 'Take off every sleeper edit on this track: laid by the app again');
  auto.disabled = !r.sleeperEdits?.length; if (auto.disabled) auto.title = 'Automatic already: no sleeper of this track is edited';
  row.append(addB, auto); box.append(row);
  // (shared with the track beside)
  const head = document.createElement('div'); head.className = 'rsub'; head.textContent = 'Shared with the track beside'; head.style.cssText = 'font-weight:600;margin-top:8px'; box.append(head);
  small(`This track's sleepers carried across the track beside it, from and to in whole studs from this track's start (0 to ${Math.floor(L)}). The tracks are one printed part there, and the other has none of its own.`);
  const name = r.name || String(i), all = design.expert?.shared ?? [];
  sharedOf(design, i).forEach((sh) => {
    const num = (which: 'from' | 'to') => {
      const inp = document.createElement('input'); inp.type = 'number'; inp.step = '1'; inp.min = '0'; inp.max = String(Math.floor(L)); inp.value = String(sh[which]); inp.style.cssText = 'flex:1 1 0;min-width:0';
      inp.title = `Where the shared sleepers ${which === 'from' ? 'start' : 'end'}, studs from this track's start. Range 0 to ${Math.floor(L)}.`; inp.setAttribute('aria-label', `Shared with ${sh.routes.slice(1).join(', ')}: ${which}`);
      inp.addEventListener('change', () => {
        const n = Math.round(Number(inp.value)), from = which === 'from' ? n : sh.from, to = which === 'to' ? n : sh.to;
        if (inp.value.trim() === '' || !Number.isFinite(n) || from < 0 || to - from < 1) { canvas.say('From and to in whole studs, at least 1 apart'); inp.value = String(sh[which]); return; }
        sh.from = from; sh.to = to; coalesceNext = `shared:${name}:${which}`; changed(); soon(render);
      });
      return inp;
    };
    const pair = document.createElement('span'); pair.style.cssText = 'display:flex;gap:4px;align-items:center';
    const out = btn('✕', () => setShared(design, all.filter((x) => x !== sh)), 'Stop sharing: each track its own sleepers again'); out.style.cssText = 'flex:none;width:auto;padding:2px 8px'; out.setAttribute('aria-label', `Stop sharing sleepers with ${sh.routes.slice(1).join(', ')}`);
    pair.append(num('from'), ' to ', num('to'), out);
    const fl = field(`With ${sh.routes.slice(1).join(', ')}, studs from the start`, pair); fl.classList.add('stack'); box.append(fl);
  });
  for (const sh of all) if (sh.routes.slice(1).includes(name)) small(`${sh.routes[0]} carries its sleepers under this track, ${sh.from} to ${sh.to} studs along ${sh.routes[0]} (set on ${sh.routes[0]}'s card).`);
  const others = design.routes.flatMap((q, j) => (j !== i && !isMono(q) && q.segs.length ? [q.name || String(j)] : []));
  const sel = document.createElement('select'); sel.append(new Option('Share its sleepers with…', ''), ...others.map((n) => new Option(n, n)));
  sel.disabled = !lay || !others.length; sel.title = !lay ? 'Only tracks on sleepers with gaps (no ballast) share sleepers' : !others.length ? 'There is no other track' : 'Pick the track beside this one: this track\'s sleepers are carried under it, along the whole of this track to start with';
  sel.addEventListener('change', () => { if (!sel.value) return; setShared(design, [...all, { routes: [name, sel.value], from: 0, to: Math.max(1, Math.floor(L)) }]); changed(true); });
  box.append(sel);
}
/**
 * (expert, stage 5b) A route card's Rails: gaps cut in a rail, guard rails along stretches of it (a side or both, each
 * its own gap), check rails added by hand, and square rail ends where it's cut into parts. Each list a row per item
 * with ✕; Rails as laid takes them all off. What can't be is said and not made (railedits.ts railProblem).
 */
function railsSection(box: HTMLElement, r: DRoute) {
  const L = cutLength(r), Lw = Math.floor(L), e = r.railEdits ?? {};
  const small = (text: string, warn = false) => { const n = document.createElement('small'); n.className = 'desc'; n.style.color = warn ? 'var(--warn)' : 'var(--muted)'; n.textContent = text; box.append(n); };
  const head = (text: string) => { const h = document.createElement('div'); h.className = 'rsub'; h.textContent = text; h.style.cssText = 'font-weight:600;margin-top:8px'; box.append(h); };
  // (the lists change under a rail edit selected on the plan, which goes by its place in them: let go of)
  const letGo = () => { if (canvas.selItem?.kind === 'rail') canvas.selectItem(undefined); };
  const put = (next: RailEdits | undefined, tag: string) => {
    letGo();
    const why = next ? railProblem(r, next) : undefined;
    if (why) { canvas.say(why); soon(render); return; }
    if (next) r.railEdits = next; else delete r.railEdits;
    coalesceNext = `rails:${r.name}:${tag}`; changed(true);
  };
  const numIn = (v: number, min: number, max: number, step: number, tip: string, set: (n: number) => void) => {
    const inp = document.createElement('input'); inp.type = 'number'; inp.min = String(min); inp.max = String(max); inp.step = String(step); inp.value = String(v); inp.title = tip; inp.style.cssText = 'flex:1 1 0;min-width:0';
    inp.addEventListener('change', () => { const n = Number(inp.value); if (inp.value.trim() === '' || !Number.isFinite(n)) { inp.value = String(v); return; } set(Math.min(max, Math.max(min, Math.round(n / step) * step))); });
    return inp;
  };
  const sideSel = (v: string | undefined, both: boolean, set: (v: string) => void) => {
    const sel = document.createElement('select');
    if (both) sel.append(new Option('Both rails', 'both'));
    sel.append(new Option('Left rail', 'left'), new Option('Right rail', 'right')); sel.value = v ?? 'both'; sel.title = 'Facing from the track\'s start';
    sel.addEventListener('change', () => set(sel.value)); return sel;
  };
  const x = (label: string, fn: () => void) => { const b = btn('✕', () => { letGo(); fn(); }, label); b.style.cssText = 'flex:none;width:auto;padding:2px 8px'; b.setAttribute('aria-label', label); return b; };
  const rowOf = (label: string, ...els: HTMLElement[]) => { const pair = document.createElement('span'); pair.style.cssText = 'display:flex;gap:4px;align-items:center'; pair.append(...els); const fl = field(label, pair); fl.classList.add('stack'); box.append(fl); };
  small(`Places in studs from the track's start (0 to ${Lw}); left and right facing from its start. Shown in orange on the plan.`);
  // (gaps)
  head('Gaps in a rail');
  small(`A cut through the rail down to the bed, ${GAP_MIN} to ${GAP_MAX} mm wide (default ${GAP_DEF}). On a curve under R${GAP_RADIUS_MIN} the build warns unless a check rail is opposite.`);
  (e.gaps ?? []).forEach((g, k) => rowOf(`Gap ${k + 1}: studs along, rail, mm wide`,
    numIn(g.at, 1, Math.max(1, L - 1), 0.25, `Studs from the track's start. Range 1 to ${+(L - 1).toFixed(2)}.`, (v) => put(withRailEdit(e, 'gaps', k, { ...g, at: v }), `gap${k}at`)),
    sideSel(g.side, true, (v) => put(withRailEdit(e, 'gaps', k, { ...g, side: v as RailGap['side'] }), `gap${k}side`)),
    numIn(g.w ?? GAP_DEF, GAP_MIN, GAP_MAX, 0.1, `How wide the gap is, mm. Range ${GAP_MIN} to ${GAP_MAX}, default ${GAP_DEF}.`, (v) => put(withRailEdit(e, 'gaps', k, { ...g, w: v }), `gap${k}w`)),
    x(`Take gap ${k + 1} out`, () => { if (!railProblem(r, withRailEdit(e, 'gaps', k, undefined) ?? {})) { const n = withRailEdit(e, 'gaps', k, undefined); if (n) r.railEdits = n; else delete r.railEdits; } })));
  { const b = btn('Add a gap', () => { letGo(); const at = Math.max(1, Math.round(L / 2)); const n = withRailEdit(e, 'gaps', undefined, { at, side: 'both' }); if (n) r.railEdits = n; }, 'One more gap, in the middle of the track to start with (then set where)'); box.append(b); }
  // (guard rails along stretches)
  head('Guard rails along stretches');
  if (r.guardRails) small('Locked: this track has guard rails all along (Guard rails). Turn those off to have them on stretches only.', true);
  else if (r.dualGauge) small('Locked: not with dual gauge: guard rails are in the way of the third rail.', true);
  else {
    small(`Inside one rail or both, pointed at each end, from and to in whole studs (at least ${RAIL_RUN_MIN} long). Gap from the rail's head: ${GUARD_GAP_MIN} to ${GUARD_GAP_MAX} studs (default ${RAIL_DEFAULTS.guardRailGapStuds}); wheels need ${FLANGEWAY_MIN} mm.`);
    (e.guards ?? []).forEach((g, k) => rowOf(`Guard rails ${k + 1}: from, to, rails, gap`,
      numIn(g.from, 0, Lw, 1, `Studs from the track's start. Range 0 to ${Lw}.`, (v) => put(withRailEdit(e, 'guards', k, { ...g, from: v }), `gd${k}from`)),
      numIn(g.to, 0, Lw, 1, `Studs from the track's start. Range 0 to ${Lw}.`, (v) => put(withRailEdit(e, 'guards', k, { ...g, to: v }), `gd${k}to`)),
      sideSel(g.side, true, (v) => { const { side: _s, ...rest } = g; put(withRailEdit(e, 'guards', k, { ...rest, ...(v !== 'both' && { side: v as RailSide }) }), `gd${k}side`); }),
      numIn(g.gap ?? RAIL_DEFAULTS.guardRailGapStuds, GUARD_GAP_MIN, GUARD_GAP_MAX, 0.01, `Studs from the rail's head. Range ${GUARD_GAP_MIN} to ${GUARD_GAP_MAX}, default ${RAIL_DEFAULTS.guardRailGapStuds}.`, (v) => put(withRailEdit(e, 'guards', k, { ...g, gap: v }), `gd${k}gap`)),
      x(`Take guard rails ${k + 1} out`, () => { const n = withRailEdit(e, 'guards', k, undefined); if (n) r.railEdits = n; else delete r.railEdits; })));
    const b = btn('Add guard rails', () => { letGo(); const n = withRailEdit(e, 'guards', undefined, { from: 0, to: Math.max(RAIL_RUN_MIN, Lw) }); if (n) r.railEdits = n; }, 'Guard rails inside both rails along the whole track to start with (then set from and to)'); box.append(b);
  }
  // (check rails by hand)
  head('Check rails added by hand');
  small(`Inside the rail on its side, the design's flangeway from its head, flared at each end; from and to in whole studs (at least ${RAIL_RUN_MIN} long). The app's own check rails are in the Trackwork panel.`);
  (e.checks ?? []).forEach((c, k) => rowOf(`Check rail ${k + 1}: from, to, inside`,
    numIn(c.from, 0, Lw, 1, `Studs from the track's start. Range 0 to ${Lw}.`, (v) => put(withRailEdit(e, 'checks', k, { ...c, from: v }), `ck${k}from`)),
    numIn(c.to, 0, Lw, 1, `Studs from the track's start. Range 0 to ${Lw}.`, (v) => put(withRailEdit(e, 'checks', k, { ...c, to: v }), `ck${k}to`)),
    sideSel(c.side, false, (v) => put(withRailEdit(e, 'checks', k, { ...c, side: v as RailSide }), `ck${k}side`)),
    x(`Take check rail ${k + 1} out`, () => { const n = withRailEdit(e, 'checks', k, undefined); if (n) r.railEdits = n; else delete r.railEdits; })));
  { const b = btn('Add a check rail', () => { letGo(); const mid = Math.floor(L / 2); const n = withRailEdit(e, 'checks', undefined, { from: Math.max(0, mid - 2), to: Math.min(Lw, mid + 2), side: 'left' }); if (n) r.railEdits = n; }, 'A check rail 4 studs long in the middle of the track to start with, inside the left rail'); b.disabled = Lw < RAIL_RUN_MIN; box.append(b); }
  // (rail ends at cuts)
  head('Rail ends where a part is cut through');
  {
    const sel = document.createElement('select');
    sel.append(new Option(`As the design: ${(design.options?.tongueRails ?? 'all') === 'square' ? 'tongues on large switches only' : 'tongues'}`, ''), new Option('Square, no tongue', 'square'));
    sel.value = e.ends ?? ''; sel.title = 'The rails\' ends where a part with this track is cut through (Long track cut into: Parts that fill the bed; a cut path; points or a crossing cut to fit the bed). Between track pieces the ends are the pieces\' connectors. Square: easier to print. Drawback: the rails\' ends aren\'t held in line by a tongue.';
    sel.addEventListener('change', () => { const { ends: _e, ...rest } = e; put(cleanRailEdits({ ...rest, ...(sel.value === 'square' && { ends: 'square' }) }), 'ends'); });
    const fl = field('Rail ends', sel); fl.classList.add('stack'); box.append(fl);
  }
  const auto = btn('Rails as laid', () => { letGo(); delete r.railEdits; }, 'Take every rail edit on this track off: gaps, guard rail stretches, check rails added, square ends'); auto.disabled = !r.railEdits; box.append(auto);
}
/**
 * A route card's Cuts into parts (expert): where its track is cut into parts by hand, a field each (studs from its
 * start), the ones no longer on its track said so; Add a cut (then a click on the track), Only these cuts, Keep the
 * cuts it has now (the app's own made its hand cuts), Automatic cuts (all of it undone).
 */
function cutsSection(box: HTMLElement, r: DRoute, i: number) {
  const L = cutLength(r), lost = new Set(lostCuts(r)), small = (text: string, warn = false) => { const n = document.createElement('small'); n.className = 'desc'; n.style.color = warn ? 'var(--warn)' : 'var(--muted)'; n.textContent = text; return n; };
  box.append(small(`Where this track is cut into separate parts: an ordinary track end each side, as between two track pieces. Studs from its start, ${CUT_MIN} to ${+(L - CUT_MIN).toFixed(1)}, at least ${CUT_MIN} apart. Left empty, the app cuts it (Settings › Cutting and joints).`));
  (r.cuts ?? []).forEach((at, k) => {
    const inp = document.createElement('input'); inp.type = 'number'; inp.step = '1'; inp.min = String(CUT_MIN); inp.max = String(Math.max(CUT_MIN, Math.floor(L - CUT_MIN))); inp.value = String(at);
    inp.title = `This cut, studs from the track's start. Range ${CUT_MIN} to ${+(L - CUT_MIN).toFixed(1)}.`;
    inp.addEventListener('change', () => {
      const n = Number(inp.value);
      const why = inp.value.trim() === '' || !Number.isFinite(n) ? 'Type how far along the cut is, studs' : setCut(r, k, n);
      if (why) { canvas.say(why); inp.value = String(at); return; }
      coalesceNext = `cut:${i}:${k}`; changed(); soon(render);
    });
    // (the field and its ✕ side by side)
    const pair = document.createElement('span'); pair.style.cssText = 'display:flex;gap:4px;align-items:center';
    const out = btn('✕', () => { setCut(r, k, undefined); if (canvas.selItem?.kind === 'cut') canvas.selectItem(undefined); }, 'Take this cut out'); out.style.cssText = 'flex:none;width:auto;padding:2px 8px'; out.setAttribute('aria-label', `Take cut ${k + 1} out`);
    inp.style.minWidth = '0'; pair.append(inp, out);
    box.append(field(`Cut ${k + 1}, studs`, pair));
    if (lost.has(at)) {
      box.append(small(`Cut ${k + 1} is past the end of the track (${+L.toFixed(1)} studs long): it isn't made.`, true));
      const to = Math.floor(L - CUT_MIN), fix = btn(`Move it to ${to}`, () => { const why = setCut(r, k, to); if (why) canvas.say(why); }, 'Put this cut back on the track, as near its end as a cut can be');
      fix.className = 'rreset'; fix.disabled = !!cutProblem(r, to, (r.cuts ?? []).filter((_, n) => n !== k)); box.append(fix);
    }
  });
  const only = document.createElement('label'); only.className = 'lockrow';
  const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = r.cutsLocked === true;
  cb.addEventListener('change', () => { if (cb.checked) r.cutsLocked = true; else delete r.cutsLocked; changed(true); });
  only.title = 'Cut this track only where its cuts here are (and at tables\' seams): the app adds none of its own, whatever changes around it. A part too long for the print bed is still cut to fit, and the warnings say so.';
  only.append(cb, ' Only these cuts: none of the app\'s own on this track');
  const row = document.createElement('div'); row.className = 'row';
  const addB = document.createElement('button'); addB.type = 'button'; addB.textContent = 'Add a cut…'; addB.title = 'Then click on this track where to cut it into parts (a whole stud along; Esc cancels). It stays one route.';
  addB.addEventListener('click', () => { canvas.setSelection([i]); canvas.cutHere(); });
  const keep = btn('Keep the cuts it has now', () => {
    const js = canvas?.overlay?.joints;
    if (!js) { canvas.say('Wait for the build to finish, then Keep the cuts it has now'); return; }
    // (the app's own joints on this track, by where they are: its hand cuts now, and only these)
    const mine = jointsOn(design, i, js).filter((s) => s >= CUT_MIN - 1e-6 && s <= L - CUT_MIN + 1e-6);
    const cuts = cleanCuts([...(r.cuts ?? []), ...mine]);
    if (cuts) r.cuts = cuts; else delete r.cuts;
    r.cutsLocked = true;
    canvas.say(`${r.name || 'This track'}: ${cuts?.length ?? 0} cut${cuts?.length === 1 ? '' : 's'} kept, and only these`);
  }, 'Make the cuts the app has made on this track its hand cuts, and tick Only these cuts: later changes to the design or the settings won\'t move them');
  const auto = btn('Automatic cuts', () => clearCuts(r), 'Take out every hand cut on this track and untick Only these cuts: the app cuts it again');
  auto.disabled = !r.cuts?.length && !r.cutsLocked;
  if (auto.disabled) auto.title = 'Automatic already: this track has no hand cuts';
  row.append(addB, keep, auto);
  box.append(only, row);
}
/** The card's sections that are the expert tools' (items.ts EXPERT_SECTIONS), by title. */
const FINE_PARTS = new Set(['Bed and underside', 'Sleepers', 'Rails', 'Labels', 'Cuts into parts']);
/** One route's card: its heading, and its form when it's open (a folded one is its heading only). */
function makeCard(r: DRoute, i: number): HTMLElement {
  {
    const box = document.createElement('details'); box.className = 'route';
    const sel = i === canvas?.selected;
    if (sel) box.classList.add('selected');
    box.open = (sel && !foldedCards.has(cardId(r, i))) || openCards.has(cardId(r, i));
    const sum = document.createElement('summary');
    const title = document.createElement('b'); title.textContent = r.name || `Route ${i + 1}`;
    const what = document.createElement('span'); what.textContent = (r.locked ? 'locked · ' : '') + (r.segs.length ? describe(r.segs) : 'empty');
    sum.append(title, what);
    sum.addEventListener('click', (e) => {
      e.preventDefault();
      // (a click on the selected route's heading folds or opens its card and keeps it selected: dropping the selection sent the next palette click to a stray new route)
      if (sel) { if (box.open) { foldedCards.add(cardId(r, i)); openCards.delete(cardId(r, i)); } else foldedCards.delete(cardId(r, i)); }
      else { foldedCards.delete(cardId(r, i)); openCards.add(cardId(r, i)); canvas.selected = i; }
      render(); canvas.draw();
    });
    // (a folded card is its heading only: its form is made when it's opened, which draws the cards again. A big layout's
    // hundreds of folded cards, each with its whole form, made every click on the plan slow)
    if (!box.open) { box.append(sum); return box; }
    const body = document.createElement('div'); body.className = 'body';
    body.append(lockToggle(r));
    // (the expert tools hidden: what the track has that they'd show is said, never out of sight, with Show)
    if (!expertTools) { const note = byHandNote(design, r); if (note) body.append(byHandRow(`${note}.`)); }
    // (a narrow-gauge track drawn on the middle of a dual-gauge end, not on its narrow gauge (designs from before the
    // two snapped together): said, and put right in one click. routeedits.ts dualEndMismatches)
    for (const q of dualEndMismatches(design).filter((m) => m.route === i)) {
      const n = document.createElement('small'); n.className = 'desc'; n.style.color = 'var(--warn)'; n.textContent = `${q.text.replace(/ \(its card's .*\)$/, '')}.`;
      body.append(n);
      const mv = q.move;
      if (mv) {
        const b = btn('Move onto the narrow gauge', () => { r.x = +(r.x + mv[0]).toFixed(6); r.y = +(r.y + mv[1]).toFixed(6); changed(true); }, `Move this track across so its rails run on from ${q.onto}'s narrow gauge`);
        b.className = 'rreset'; b.disabled = !!r.locked; if (r.locked) b.title = 'Locked: unlock this track to move it';
        body.append(b);
      }
    }
    // (the expert tools' sections, after the others, under the line that shows them)
    const fine = document.createElement('div');
    // (the card in folding sections, each remembered open or shut for every card: only the shape open to start with)
    const part = (title: string, note = '', toggle?: { on: boolean; set: (v: boolean) => void; tip: string; locked?: string }) => {
      const d2 = document.createElement('details'); d2.className = 'rsub'; d2.open = openParts.has(title) && (!toggle || toggle.on);
      const s2 = document.createElement('summary'); s2.textContent = title;
      if (toggle) {
        // (a feature with a switch: off, the section is its title and the switch, nothing more; its options come once it's on)
        const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = toggle.on; cb.title = toggle.tip; cb.className = 'rswitch'; cb.setAttribute('aria-label', `${title}: on or off`);
        cb.addEventListener('click', (e) => e.stopPropagation());
        cb.addEventListener('change', () => { toggle.set(cb.checked); if (cb.checked) openParts.add(title); changed(true); });
        if (toggle.locked) { cb.disabled = true; cb.title = `Locked: ${toggle.locked}`; note = `off · locked: ${toggle.locked}`; }
        s2.prepend(cb);
        if (!toggle.on) { d2.classList.add('off'); s2.addEventListener('click', (e) => { if (e.target !== cb) e.preventDefault(); }); }
      }
      if (note) { const n2 = document.createElement('span'); n2.textContent = note; s2.append(n2); }
      d2.addEventListener('toggle', () => { if (d2.open) openParts.add(title); else openParts.delete(title); keepParts(); });
      const b2 = document.createElement('div'); d2.append(s2, b2); (FINE_PARTS.has(title) ? fine : body).append(d2); return b2;
    };
    const shape = part('Shape', `${r.segs.length} piece${r.segs.length === 1 ? '' : 's'}`);
    const hBox = document.createElement('div');
    const place = part('Place', `${r.x}, ${r.y} · ${r.heading}°${isMono(r) ? ' · monorail' : ''}${!isMono(r) && r.gaugeStuds !== undefined && r.gaugeStuds !== design.gaugeStuds ? ` · gauge ${r.gaugeStuds}` : ''}`);
    const name = document.createElement('input'); name.value = r.name; name.type = 'text';
    // (routes are known by their names, in the trackwork and the switches: no two the same)
    name.addEventListener('change', () => {
      const v = name.value.trim();
      if (!v || design.routes.some((q, j) => j !== i && q.name === v)) { name.value = r.name; setStatus(infoEl.textContent ?? '', v ? `There's already a route called ${v}: names must differ` : 'A route needs a name', false, true); return; }
      // (just a name: the trackwork's references to it renamed too, no rebuild)
      const was = r.name;
      if (openCards.delete(cardId(r, i))) openCards.add(v);
      renameAnchors(design, cardId(r, i), v);
      renameApart(design, cardId(r, i), v);
      renameShared(design, cardId(r, i), v);
      renameAccept(design, cardId(r, i), v);
      r.name = v;
      for (const e of Object.values(design.trackwork?.points ?? {})) if (e.drop) e.drop = e.drop.map((id) => (id === was ? v : id));
      changed(false, true, false); soon(render);
    });
    place.append(field('Name', name),
      field('Start x, studs', num(r.x, (n) => { carrying(i, () => { r.x = n; }); soon(render); }, 1, 'Where it starts, studs across the plan.', LIMITS.start)),
      field('Start y, studs', num(r.y, (n) => { carrying(i, () => { r.y = n; }); soon(render); }, 1, 'Where it starts, studs up the plan.', LIMITS.start)),
      field('Heading ° (0 = up, + = left)', num(r.heading, (n) => { carrying(i, () => { r.heading = n; }); soon(render); }, 22.5, 'The way it sets off, degrees: 0 up the plan, + turned left.', LIMITS.heading)),
      rangeNote('Start -10000 to 10000 studs; heading -360 to 360°.'));
    {
      // (what runs on it: train track or the monorail beam)
      const sys = document.createElement('select');
      sys.append(new Option('Train track', 'train'), new Option('Monorail', 'monorail'));
      sys.value = isMono(r) ? 'monorail' : 'train';
      sys.title = 'Train track, or LEGO monorail: the 4-stud beam with a rack down the middle.';
      sys.addEventListener('change', () => { setSystem(r, sys.value === 'monorail' ? 'monorail' : 'train'); changed(true); renderOptions(); });
      place.append(field('Track', sys));
      // (its own gauge: the design's, unless set here; the value in force is said, with a reset)
      place.append(overrideRow({
        label: 'Gauge, studs', cur: isMono(r) ? undefined : r.gaugeStuds, def: design.gaugeStuds, defWhere: 'Settings › Track and sleepers › Gauge for new tracks', range: LIMITS.gauge, step: 1,
        help: 'Studs between this track\'s rails. Tracks of different gauges cross and run side by side in one design.',
        locked: isMono(r) ? 'a monorail beam has no gauge' : undefined, set: (v) => { const was = routeGaugeStuds(design, r); if (v === undefined) delete r.gaugeStuds; else r.gaugeStuds = clamp(Math.round(v), LIMITS.gauge); reseatOnDual(design, design.routes.indexOf(r), was); changed(true); },
      }));
      // (monorail: the beam's height off the baseplate, in plates; empty: the supports' height in Settings, or on the baseplate)
      const hi = document.createElement('input'); hi.type = 'number'; hi.step = '1'; hi.min = '0'; hi.max = String(LIMITS.plates[1]);
      hi.value = r.monoHeight === undefined ? '' : String(r.monoHeight); hi.placeholder = 'auto';
      hi.title = isMono(r) ? 'The beam\'s height off the baseplate in plates (3.2 mm). Empty: the supports\' height (Settings › Monorail), or on the baseplate. Raise it to pass over train track or another monorail (5 plates clear of a beam, more over track).'
        : 'Train track: its height off the baseplate at its start, in plates (3.2 mm), on what Raised track stands on says (printed pillars, or LEGO bricks and plates in the parts list). The pieces are printed level and laid on them. Empty: on the baseplate.';
      hi.addEventListener('change', () => { const n = Math.round(Number(hi.value)); if (hi.value.trim() === '' || !Number.isFinite(n)) { delete r.monoHeight; delete r.monoHeightEnd; /* (its end height is locked without it: not kept, to take effect unseen) */ } else r.monoHeight = clamp(n, LIMITS.plates); changed(); soon(render); });
      hBox.append(field(isMono(r) && r.monoHeightEnd !== undefined ? 'Start height, plates' : 'Height, plates', hi));
      // (a ramp: its height at its end; empty: level)
      const he = document.createElement('input'); he.type = 'number'; he.step = '1'; he.min = '0'; he.max = String(LIMITS.plates[1]);
      he.value = r.monoHeightEnd === undefined ? '' : String(r.monoHeightEnd); he.placeholder = 'level';
      he.disabled = r.monoHeight === undefined;
      he.title = r.monoHeight === undefined ? 'Locked: set its Height first' : !isMono(r) ? 'Train track: its height at its end, in plates: an even grade from its start height to this. The standard is 2.5% (a plate a 16-stud straight; a whole turn of R40 rises 15.7 plates, R104 40.8). Empty: level.' : 'Its height at its end, in plates: it ramps from its start height to this, easing in and out (level at both ends). Empty: level. It may be as steep as LEGO\'s monorail ramps (21° at the steepest): those rise 5 bricks over each 32-stud piece.';
      he.addEventListener('change', () => { const n = Math.round(Number(he.value)); if (he.value.trim() === '' || !Number.isFinite(n)) delete r.monoHeightEnd; else r.monoHeightEnd = clamp(n, LIMITS.plates); changed(); soon(render); });
      hBox.append(field(isMono(r) ? 'End height, plates (a ramp)' : 'End height, plates (a grade)', he));
      // (train track on a grade: how steep, against the standard 2.5%)
      if (!isMono(r) && r.monoHeight !== undefined && r.monoHeightEnd !== undefined && r.monoHeightEnd !== r.monoHeight) {
        const g = gradeOf(r), n5 = document.createElement('small'); n5.className = 'desc';
        n5.textContent = `Grade ${g.toFixed(2)}%${g > 4 ? ': too steep for most LEGO trains' : g > 2.5 + 1e-6 ? ': steeper than the standard 2.5%' : ''}.`;
        if (g > 2.5 + 1e-6) n5.style.color = 'var(--warn)';
        hBox.append(n5);
      }
      hBox.append(rangeNote('Heights: 0 to 250 plates; empty: none.'));
      if (r.monoHeight === undefined) { const n4 = document.createElement('small'); n4.className = 'desc'; n4.textContent = 'End height: locked until Height is set.'; n4.style.color = 'var(--warn)'; hBox.append(n4); }
    }
    r.segs.forEach((_, k) => {
      const row = segRow(r, k, i);
      // (hovered: that straight or curve picked out on the plan)
      row.addEventListener('mouseenter', () => { canvas.highlightSeg = [i, k]; canvas.draw(); });
      row.addEventListener('mouseleave', () => { canvas.highlightSeg = undefined; canvas.draw(); });
      shape.append(row);
    });
    // (a banked curve on it: its ramps' settings, its own or the design's)
    if (expertTools && !isMono(r) && r.segs.some((sg) => sg.kind === 'curve' && (sg.bank ?? 0) > 0)) for (const key of ['bankRampAt', 'bankRampStuds', 'bankClimb'] as const) shape.append(ownRow(r, i, key));
    // (which sections this route has, and what each says shut: cardsections.ts)
    const id = r.name || String(i), items = canvas?.overlay?.items ?? [];
    const keys = new Set(items.filter((it) => it.kind === 'points' && !it.cand && (it.routes ?? []).slice(1).includes(id)).map((it) => it.key));
    // (the sections that are the expert tools' own: only while those are shown)
    const secs = cardSections(design, r, { branches: keys.size > 0 }), sec = (sid: SectionId) => (expertTools || !EXPERT_SECTIONS.includes(sid) ? secs.find((x) => x.id === sid) : undefined);
    { const hs = part(sec('height')!.title, sec('height')!.summary); hs.append(...hBox.childNodes); moreRows(hs, r, i, 'raised'); }
    if (sec('ends')) {
      const ends = part('Ends', sec('ends')!.summary);
      // (each end: an ordinary end connector, or a buffer stop)
      for (const [prop, label] of [['startEnd', 'Starts in'], ['endEnd', 'Ends in']] as const) {
        const es = document.createElement('select');
        for (const [v, t] of [['connector', `An end connector (${pegDefault(design.options) ? 'with' : 'no'} peg and clip: the design's)`], ['peg', 'An end connector with its peg and clip'], ['nopeg', 'An end connector, rail tongues only'], ['square', 'Square rail ends (rails held in line by the plate only)'], ['buffer', 'A buffer stop']]) es.append(new Option(t, v));
        es.value = r[prop] ?? 'connector';
        es.title = 'An ordinary end connector, to join more track (with its peg and clip, or rail tongues only), or a buffer stop: the rails run into two posts joined by a buffer beam, its last two studs (the Buffer stops settings)';
        es.addEventListener('change', () => { if (es.value === 'connector') delete r[prop]; else r[prop] = es.value as EndKind; changed(true); });
        const f = field(label, es); f.classList.add('stack'); ends.append(f);
      }
      moreRows(ends, r, i, 'buffer', 'Buffer stops');
    }
    // (guard rails and dual gauge: a section each, a switch in the heading; the options come once it's on; none on a monorail)
    if (sec('guard')) {
      const g = part('Guard rails', sec('guard')!.summary, { locked: sec('guard')!.locked, on: !!r.guardRails, set: (v) => { r.guardRails = v || undefined; }, tip: 'Guard rails: one inside each running rail, as on bridges, to keep a derailed train on the track. More to print; fewer studs between the rails. ' + LEFT_OUT });
      if (r.guardRails && sec('guard')!.note) { const n = document.createElement('small'); n.className = 'desc'; n.style.color = 'var(--warn)'; n.style.fontWeight = '600'; n.textContent = sec('guard')!.note!; g.append(n); }
      if (r.guardRails) extraRailFields(r, g, 'guard');
    }
    if (sec('dual')) {
      const g = part('Dual gauge', sec('dual')!.summary, { locked: sec('dual')!.locked, on: !!r.dualGauge, set: (v) => { r.dualGauge = v || undefined; }, tip: 'Dual gauge: a third rail, so trains of a narrower gauge run on it and one running rail. More to print; no studs near the third rail. ' + LEFT_OUT });
      if (r.dualGauge && sec('dual')!.note) { const n = document.createElement('small'); n.className = 'desc'; n.style.color = 'var(--warn)'; n.style.fontWeight = '600'; n.textContent = sec('dual')!.note!; g.append(n); }
      if (r.dualGauge) extraRailFields(r, g, 'dual');
    }
    if (sec('bed')) bedSection(part('Bed and underside', sec('bed')!.summary), r, i);
    // (a branch, i.e. a switch's: its lever's side, where it branches; shown once the plan knows it's one)
    if (sec('levers')) {
      const lev = part('Points and levers', sec('levers')!.summary);
      const sel = document.createElement('select');
      const opt = design.options?.throwSide ?? 'auto';
      for (const [v, t] of [['auto', opt === 'auto' ? 'Auto: away from this branch' : `As the Settings say (${opt})`], ['left', 'Left'], ['right', 'Right']]) sel.append(new Option(t, v));
      sel.value = r.throwSide ?? 'auto';
      sel.title = 'Which side the lever goes at the points where this track branches off another, as you face along them from their toe';
      sel.addEventListener('change', () => { r.throwSide = sel.value as DRoute['throwSide']; changed(true); });
      const f = field('Lever side where it branches', sel); f.classList.add('stack'); lev.append(f);
      const hand = [...keys].filter((k) => design.trackwork?.throw?.[k]?.side);
      if (hand.length) {
        const n = document.createElement('small'); n.className = 'desc';
        n.textContent = `The lever${keys.size > 1 ? 's' : ''} here ${hand.length > 1 ? 'were' : 'was'} dragged across by hand, which wins: set its Side back to Auto in the Trackwork panel for this to apply.`;
        lev.append(n);
      }
    }
    if (sec('sleepers')) sleepersSection(part(sec('sleepers')!.title, sec('sleepers')!.summary), r, i);
    if (sec('rails')) { const rb = part(sec('rails')!.title, sec('rails')!.summary); railsSection(rb, r); moreRows(rb, r, i, 'check', 'Check rails and flangeways'); }
    if (sec('labels')) moreRows(part(sec('labels')!.title, sec('labels')!.summary), r, i, 'labels');
    if (sec('cuts')) { const cb = part(sec('cuts')!.title, sec('cuts')!.summary); cutsSection(cb, r, i); cb.append(ownRow(r, i, 'legoTrack')); }
    const add = document.createElement('div'); add.className = 'row';
    add.append(
      btn('+ Straight', () => r.segs.push({ kind: 'straight', studs: 16 })),
      btn('+ Curve L', () => r.segs.push({ kind: 'curve', radius: 40, angle: 22.5 })),
      btn('+ Curve R', () => r.segs.push({ kind: 'curve', radius: 40, angle: -22.5 })),
    );
    const more = document.createElement('div'); more.className = 'row';
    more.append(
      btn('New route from its end', () => { const e = endOf(design, i); design.routes.push({ name: freeName(design, 'R'), ...e, segs: [{ kind: 'straight', studs: 16 }], ...(isMono(r) && { system: 'monorail' as const }) }); }),
      btn('Delete', () => {
        { const why = lockedWhy(design, [i]); if (why) { canvas.say(why); return; } }
        // (the routes after it move up one: the selection stays on the routes it was on)
        const keep = canvas.selection().filter((j) => j !== i).map((j) => (j > i ? j - 1 : j));
        design.routes.splice(i, 1); openCards.clear(); canvas.stopDrawing(); canvas.selectItem(undefined);
        canvas.selected = keep[0]; canvas.extra = new Set(keep.slice(1)); updateSelbar();
      }),
    );
    if (!isMono(r)) {
      const tune = document.createElement('button');
      tune.type = 'button'; tune.className = 'finetune'; tune.setAttribute('aria-expanded', String(expertTools));
      tune.textContent = expertTools ? '▾ Fine-tuning' : '▸ Fine-tune: ballast, cuts, rails, sleepers, labels';
      tune.title = expertTools ? 'Hide the fine-tuning, on the plan and in the cards: nothing in the design changes' : 'Give this track, or part of it, settings of its own; cut it where you choose; edit its rails and sleepers one by one';
      tune.addEventListener('click', () => setExpert(!expertTools));
      body.append(tune, fine);
    }
    more.lastElementChild!.className = 'danger';
    shape.append(add, rangeNote(`A straight: 0 to 2000 studs. A curve: radius ${radiusRange(r)[0]} to ${radiusRange(r)[1]} studs, up to 360° either way (add another to go on round).`)); body.append(more);
    box.append(sum, body);
    return box;
  }
}
/** Just route i's card drawn again (a handle being dragged on the plan changes that route alone: the other cards stay as they are). */
function renderCard(i: number) {
  const old = routesEl.children[i];
  if (!old || routesEl.children.length !== design.routes.length || !design.routes[i]) return render();
  keepingFocus(document.querySelector('aside')!, () => { canvas.highlightSeg = undefined; old.replaceWith(makeCard(design.routes[i], i)); });
}

// ---------- building ----------
// (one build at a time; a build still going when a newer one is asked for is
// given a second to finish, then the worker is replaced, so a slow build of
// a big layout never holds up the next change)
// (which build's messages count, the worker replaced when it's stuck or its kernel's broken: buildrun.ts)
const runner = new BuildRunner({
  spawn: () => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }) as unknown as WorkerPort,
  message: (d) => onBuilt(d),
  // (said, and the bar back at the start: the build's from nothing again, not stuck)
  retrying: () => { $('build-what').textContent = 'The geometry kernel ran out of memory: building again from the start…'; $('build-bar').style.width = '0%'; },
});
let pieces: Piece[] = [], timer: number | undefined;
/** The 3D view and the downloads: building (a newer design than the pieces), out of date (stopped, or the last build failed), or up to date. */
let building = false, stale = false;
/** What the last build said, for a problem report. */
let lastBuild: { warnings: string[]; issues: { at: [number, number]; r: number; text: string }[]; ms?: number } = { warnings: [], issues: [] };
/** The view (3D camera, toggles, plan) from a report just opened, applied once its design has built. */
let pendingView: Report | undefined;
/** The first build of the design as last let go of (a lever dropped is held where it was put on the plan till then). */
let settleFrom = 0;
const hasTrack = () => design.routes.some((r) => r.segs.length > 0);
/** Build the 3D view after each change (Auto in the 3D view's bar; remembered), and only while it's showing; else just the plan's trackwork. */
let autoBuild = true, show3d = true;
try { autoBuild = localStorage.getItem('btd-auto') !== '0'; show3d = localStorage.getItem('btd-3d') !== '0'; } catch { /* fine */ }
const want3d = () => autoBuild && show3d;
/** Auto turned off or the 3D view hidden while the parts are building: that build is dropped for the plan alone (the 3D view out of date till it's wanted again). */
function dropBuild() { if (dropsBuild(building, autoBuild, show3d)) { stale = true; requestBuild(); } }
/** force: the 3D view too, whatever Auto says (Build pressed, the view shown again). */
function requestBuild(force = false) {
  clearTimeout(timer);
  const planOnly = planOnlyFor(autoBuild, show3d, force);
  // (nothing to build: no need to ask the worker, which would only say so)
  if (!hasTrack()) {
    runner.skip();
    buildDone(); stale = false; pieces = []; showPieces(pieces); canvas.overlay = undefined; updateLegend(); canvas.draw(); renderTrackwork([]); refreshOptions();
    setStatus('Nothing to build yet: draw some track, or pick a template.');
    return;
  }
  runner.request(structuredClone(design), planOnly);
  // (just the plan's trackwork: quick, and nothing built, so no build's progress or Stop; said quietly in the status line)
  if (planOnly) planStarted(); else buildStarted();
}
/** Stop the build that's going (a big layout taking its time): the 3D view stays as it was, out of date, till Rebuild. */
function stopBuild() {
  clearTimeout(timer);
  runner.stop();
  buildDone(); stale = true;
  setStatus('Build stopped: the 3D view and the downloads are of the design before your last changes.', '', true);
}

/** The status line under the 3D view: what was built (info), what's wrong or worth knowing (problem), and Rebuild when it's out of date. */
/** The build's notes, over the foot of the view: open or shut (the bar's button). */
const openNotes = (on: boolean) => { $('status').classList.toggle('open', on); $('notes-btn').setAttribute('aria-expanded', String(on)); };
$('notes-btn').addEventListener('click', () => openNotes(!$('status').classList.contains('open')));
/** built: a finished build, as the bar says it in short; its line and its notes are then shown when asked for. */
function setStatus(info: string, problem = '', rebuild = false, warn = false, built?: string) {
  infoEl.textContent = info; errEl.textContent = problem; errEl.classList.toggle('warn', warn);
  $('rebuild').hidden = !rebuild;
  // (what a build says is in the bar: its parts, and its notes behind a button; anything else stays in view)
  $('status').classList.toggle('done', built !== undefined); if (built === undefined) openNotes(false);
  if (built !== undefined) $('sum').textContent = built; $('sum').classList.toggle('old', built === undefined);
  const nb = $('notes-btn'), n = built !== undefined ? lastBuild.warnings.length : 0;
  nb.hidden = built === undefined; nb.classList.toggle('plain', !n); nb.textContent = n ? `⚠ ${plural(n, 'note')}` : 'Build details';
  nb.title = n ? 'What the build found worth knowing: click to read' : 'What was built, its size, and how long it took';
  $('view3d').classList.toggle('stale', stale);
  updateExports();
}
/** The downloads: only of an up-to-date build. */
function updateExports() {
  const why = building ? 'Wait for the build to finish' : !pieces.length ? 'Nothing built yet' : stale ? 'The 3D view is out of date: rebuild first' : '';
  const tips: Record<string, string> = {
    'export-stl': 'Download the parts for printing as STL (a zip when there are several)',
    'export-3mf': 'Download the parts for printing as one 3MF, for any slicer: packed onto beds of the print bed\'s size (Settings), a big part alone on its bed, small ones together (OrcaSlicer and Bambu Studio open each bed as its own plate)',
    'export-lego': 'Download the parts to buy (a CSV, and a BrickLink wanted list of the LEGO ones): plain track as LEGO straights and R40 curves or BrickTracks curves, switches as LEGO\'s or BrickTracks\', the straights\' ballast as LEGO plates',
    'parts-open': 'The parts list: what to buy (plain track as LEGO straights and R40 curves or BrickTracks curves, the straights\' ballast as LEGO plates) and what to print',
    'print-easyprint': 'Send the parts to EasyPrint, Prusa\'s slicer on the web, to slice and print them (this uploads them to Prusa; you sign in there)',
    'print-prusaslicer': 'Open the parts in PrusaSlicer on this computer (this uploads them to Prusa, which hands them to PrusaSlicer)',
    'print-orcaslicer': 'Open the parts in OrcaSlicer on this computer (this uploads them to Prusa for half an hour, and OrcaSlicer downloads them from there)',
    'print-bambustudio': 'Open the parts in Bambu Studio on this computer (this uploads them to Prusa for half an hour, and Bambu Studio downloads them from there)',
    'export-layout': 'Download a parts library for the layout designer (a zip): one part per printed track part, each with its picture and connection points, and a set of them all as designed. Help says how to load it',
  };
  for (const id of ['export-stl', 'export-3mf', 'print-easyprint', 'print-prusaslicer', 'print-orcaslicer', 'print-bambustudio', 'export-layout', 'export-lego', 'parts-open']) {
    const b = $<HTMLButtonElement>(id), none = id === 'export-lego' ? !legoParts(pieces).length : id === 'export-stl' || id === 'export-3mf' || id.startsWith('print-') ? !pieces.some((p) => !p.lego) : false;
    b.disabled = !!why || none;
    b.title = why ? `${why}` : none ? (id === 'export-lego' ? 'No LEGO parts: every piece is printed (Settings: Bought track)' : 'Nothing to print: every piece is LEGO\'s own') : tips[id];
  }
}

/**
 * The design changed: save it and rebuild. record: an undo step, which is a change let go of; false is a drag still going
 * on (a route, a handle, a table, a lever), where nothing is stored, listed or counted on each mouse move (the plan
 * draws itself): the design is saved once on release, so a reload mid-drag brings back the last released design.
 * build: false for what doesn't change the parts (a route's name).
 */
/** (the Trackwork panel is set up further down: its joints' rows are drawn again after a change only once it is) */
let twReady = false;
/** (whether the panel's rows were last drawn with a joint picked out: drawn again when a joint is selected or let go of) */
let twJointShown = false;
/** The setting being changed (set just before `changed`): changes to it within a second are one undo step. */
let coalesceNext: string | undefined;
/** Each route with hand cuts as it was at the last finished action (its pieces, its cuts), and its cuts as last moved to follow a reshape since. */
let cutsWere = new Map<DRoute, { segs: string; cuts: string; moved?: string }>();
/**
 * A route's hand cuts go with its track when one of its pieces is reshaped (a handle dragged, a number typed:
 * routecuts.ts followCuts), worked out from how it was at the last finished action, so a drag there and back loses
 * nothing. Only cuts nothing else has changed since: an undo, a cut typed, a split or a join bring their own.
 */
function followHandCuts(record: boolean) {
  for (const r of design.routes) {
    const was = cutsWere.get(r), now = JSON.stringify(r.cuts ?? []);
    if (!was || !r.cuts?.length || (now !== was.cuts && now !== was.moved)) continue;
    const segs = JSON.stringify(r.segs);
    if (segs === was.segs) { if (now !== was.cuts) r.cuts = JSON.parse(was.cuts); continue; }
    const cuts = followCuts({ segs: JSON.parse(was.segs) }, { segs: r.segs, cuts: JSON.parse(was.cuts) });
    if (cuts) r.cuts = cuts; else delete r.cuts;
    was.moved = JSON.stringify(r.cuts ?? []);
  }
  if (record) noteHandCuts();
}
/** Each route with stretches as it was at the last finished action, and its stretches as last moved to follow a reshape since. */
let stretchesWere = new Map<DRoute, { segs: string; st: string; moved?: string }>();
/** A route's stretches with their own settings go with its track when one of its pieces is reshaped, as its hand cuts do (followHandCuts). */
function followOwnStretches(record: boolean) {
  for (const r of design.routes) {
    const was = stretchesWere.get(r), now = JSON.stringify(r.stretches ?? []);
    if (!was || !r.stretches?.length || (now !== was.st && now !== was.moved)) continue;
    const segs = JSON.stringify(r.segs);
    if (segs === was.segs) { if (now !== was.st) r.stretches = JSON.parse(was.st); continue; }
    const at = alongAfter({ segs: JSON.parse(was.segs) }, r), st = at ? followStretches(JSON.parse(was.st), at) : JSON.parse(was.st) as Stretch[];
    if (st) r.stretches = st; else delete r.stretches;
    was.moved = JSON.stringify(r.stretches ?? []);
  }
  if (record) noteStretches();
}
/** Each route with sleepers edited by hand or shared as it was at the last finished action, and its edits as last moved to follow a reshape since. */
let sleepersWere = new Map<DRoute, { segs: string; es: string; moved?: string }>();
function noteSleepers() { sleepersWere = new Map(design.routes.filter((r, i) => r.sleeperEdits?.length || sharedOf(design, i).length).map((r) => [r, { segs: JSON.stringify(r.segs), es: JSON.stringify(r.sleeperEdits ?? []) }])); }
/**
 * A route's sleepers edited by hand go with its track when one of its pieces is reshaped, as its hand cuts do
 * (followHandCuts); the stretches it shares its sleepers along too, once the reshape is finished.
 */
function followSleepers(record: boolean) {
  design.routes.forEach((r, i) => {
    const was = sleepersWere.get(r), now = JSON.stringify(r.sleeperEdits ?? []);
    if (!was || (now !== was.es && now !== was.moved)) return;
    const segs = JSON.stringify(r.segs);
    if (segs === was.segs) { if (now !== was.es) { const es = JSON.parse(was.es) as SleeperEdit[]; if (es.length) r.sleeperEdits = es; else delete r.sleeperEdits; } return; }
    const at = alongAfter({ segs: JSON.parse(was.segs) }, r);
    if (!at) return;
    const es = followSleeperEdits(JSON.parse(was.es), at);
    if (es) r.sleeperEdits = es; else delete r.sleeperEdits;
    was.moved = JSON.stringify(r.sleeperEdits ?? []);
    if (record) followShared(design, r.name || String(i), at);
  });
  if (record) noteSleepers();
}
/** (stage 5b) Each route with rails edited by hand as it was at the last finished action, and its edits as last moved to follow a reshape since. */
let railsWere = new Map<DRoute, { segs: string; es: string; moved?: string }>();
function noteRails() { railsWere = new Map(design.routes.filter((r) => r.railEdits).map((r) => [r, { segs: JSON.stringify(r.segs), es: JSON.stringify(r.railEdits) }])); }
/** A route's rails edited by hand go with its track when one of its pieces is reshaped, as its sleepers do. */
function followRails(record: boolean) {
  for (const r of design.routes) {
    const was = railsWere.get(r), now = JSON.stringify(r.railEdits ?? null);
    if (!was || (now !== was.es && now !== was.moved)) continue;
    const segs = JSON.stringify(r.segs);
    if (segs === was.segs) { if (now !== was.es) r.railEdits = JSON.parse(was.es) as RailEdits; continue; }
    const at = alongAfter({ segs: JSON.parse(was.segs) }, r);
    if (!at) continue;
    const re = followRailEdits(JSON.parse(was.es) as RailEdits, at);
    if (re) r.railEdits = re; else delete r.railEdits;
    was.moved = JSON.stringify(r.railEdits ?? null);
  }
  if (record) noteRails();
}
/** The routes with stretches noted as they are now (an action finished, or another design opened). */
function noteStretches() { stretchesWere = new Map(design.routes.filter((r) => r.stretches?.length).map((r) => [r, { segs: JSON.stringify(r.segs), st: JSON.stringify(r.stretches) }])); }
/** The routes with hand cuts noted as they are now (an action finished, or another design opened). */
function noteHandCuts() { cutsWere = new Map(design.routes.filter((r) => r.cuts?.length).map((r) => [r, { segs: JSON.stringify(r.segs), cuts: JSON.stringify(r.cuts) }])); }
/** (stage 6) Each route's hand cuts as they were at the last change: a cut moved takes its own joint kind with it (connectors.ts carryCutJoints). */
const cutsSeen = new WeakMap<DRoute, number[]>();
function followCutJoints() {
  for (const r of design.routes) {
    const now = r.cuts ?? [], was = cutsSeen.get(r);
    if (r.cutJoints && was && JSON.stringify(was) !== JSON.stringify(now)) { const cj = carryCutJoints(r.cutJoints, was, now); if (cj) r.cutJoints = cj; else delete r.cutJoints; }
    else if (r.cutJoints && !now.length) delete r.cutJoints;
    cutsSeen.set(r, [...now]);
  }
}
function changed(rerender = false, record = true, build = true) {
  // (the trackwork's hand edits go with their track: each one's place worked out again from the route it's on)
  followTrackwork(design, canvas?.overlay?.items ?? []);
  followHandCuts(record);
  followCutJoints();
  followOwnStretches(record);
  followSleepers(record);
  followRails(record);
  followCutPaths(record);
  if (record) {
    // (tracks taken apart that no longer touch: forgotten, so that put together again they're joined as any are)
    pruneApart(design);
    // (sleepers shared with a track that's gone: not shared any more)
    pruneShared(design);
    pruneAccept(design);
    history.record(JSON.stringify(design), coalesceNext);
    coalesceNext = undefined;
    settleFrom = runner.id + 1; // (the next build is of the design as let go of)
    save(); showDesign();
    updateLegend();
    if (rerender) render();
    // (the Trackwork panel's joints are the design's as it is now: listed again where they've changed)
    if (twReady) renderTrackwork(twList);
    canvas?.draw();
    updateHistoryButtons();
  } else {
    if (rerender) render();
    canvas?.drawSoon();
  }
  if (!build) return;
  clearTimeout(timer);
  timer = window.setTimeout(requestBuild, 150);
  // (Auto off: only the plan's updated, the 3D view out of date till Build)
  if (want3d()) building = true; else if (pieces.length) stale = true;
  updateExports();
}

// The build status, in the status line while it builds: what the worker is doing, and for how long.
let buildT0 = 0, buildTick: number | undefined;
function buildStarted() {
  buildT0 = performance.now(); building = true; updateExports();
  $('buildstatus').hidden = false; $('build-what').textContent = 'Building…'; $('build-time').textContent = ''; $('build-bar').style.width = '0%';
  clearInterval(buildTick);
  buildTick = window.setInterval(() => { $('build-time').textContent = `${((performance.now() - buildT0) / 1000).toFixed(1)} s`; }, 100);
}
/** Just the plan's trackwork being worked out (Auto off, or the 3D view hidden): no build chip, a quiet word in the status line. */
function planStarted() {
  buildDone();
  $('rebuild').textContent = 'Build';
  setStatus('Updating the plan…', '', show3d);
}
function buildDone() { clearInterval(buildTick); $('buildstatus').hidden = true; building = false; updateExports(); }
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** With the build's trackwork in: a hand edit a hair off its item (its place worked out from its route, the build's rounded) put onto it, and built again with it. */
function settleEdits(items: TwItem[]) {
  if (!reconcileTrackwork(design, items)) return;
  save();
  clearTimeout(timer); timer = window.setTimeout(requestBuild, 0);
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- (the worker's messages, as worker.ts posts them)
function onBuilt(d: any) {
  // (the trackwork, ahead of the pieces: the plan and the Trackwork panel can be worked on while they build)
  if (d.early) { canvas.overlay = d.early; if (d.id >= settleFrom) canvas.settled(); settleEdits(d.early.items ?? []); updateLegend(); canvas.draw(); renderTrackwork(d.early.items ?? []); refreshOptions(); refreshRoutes(); return; }
  // (just the plan's trackwork, the 3D view not built: out of date till Build)
  if (d.planDone) {
    buildDone(); stale = true;
    $('rebuild').textContent = 'Build';
    setStatus(show3d ? 'The 3D view is built when you press Build (Build as I draw is off).' : 'The 3D view is hidden: it\'s built when you show it.', '', show3d);
    return;
  }
  if (d.progress) { $('build-what').textContent = `${d.progress}…`; $('build-bar').style.width = `${Math.round((d.frac ?? 0) * 100)}%`; return; }
  buildDone();
  // (the plan keeps the trackwork it was sent; the 3D view the last pieces that built, greyed)
  if (d.error) { stale = pieces.length > 0; setStatus('', `Can't build this: ${d.error}${stale ? ' (the 3D view shows the last design that built)' : ''}`); return; }
  stale = false;
  canvas.overlay = d.overlay; if (d.id >= settleFrom) canvas.settled();
  updateLegend();
  canvas.draw();
  pieces = d.pieces;
  lastBuild = { warnings: [...(d.info.warnings as string[])], issues: (d.overlay.issues ?? []).map((q: { at: [number, number]; r: number; text: string }) => ({ at: q.at, r: q.r, text: q.text })), ms: d.info.ms };
  showPieces(pieces);
  showIssues(d.overlay.issues ?? []);
  renderTrackwork(d.overlay.items ?? []);
  refreshOptions(); refreshRoutes();
  const i = d.info;
  const trackwork = [i.switches && plural(i.switches, 'switch', 'switches'), i.crossings && plural(i.crossings, 'rail crossing'), i.checkRails && plural(i.checkRails, 'check rail')].filter(Boolean).join(', ');
  // (what's bought: the track pieces; the bricks a raised track stands on are in the parts list, not counted here)
  const nLego = pieces.filter((p) => p.lego && p.name !== 'risers-bought').length, nPrint = pieces.filter((p) => !p.lego).length;
  setStatus(`${trackwork ? `${trackwork} · ` : ''}${plural(nPrint, 'part')} to print${turnedText(i.turned ?? 0, nPrint)}${nLego ? ` · ${plural(nLego, 'bought track piece')}` : ''} · ${i.size.map((v: number) => v.toFixed(0)).join(' × ')} mm · ${(i.volume / 1000).toFixed(1)} cm³ · built in ${(i.ms / 1000).toFixed(1)} s`,
    (i.warnings as string[]).join('; '), false, true, `${plural(nPrint, 'part')} · ${(i.volume / 1000).toFixed(0)} cm³${nLego ? ` · ${nLego} bought` : ''}`);
  // (the view a report was opened with, once its parts are there; and this design kept among the ones built lately)
  if (pendingView) { const v = pendingView; pendingView = undefined; applyView(v); }
  if (d.id >= settleFrom) rememberBuilt();
}
$('build-stop').addEventListener('click', stopBuild);
$('rebuild').addEventListener('click', () => { stale = false; setStatus(''); requestBuild(true); $('rebuild').textContent = 'Rebuild'; });
// Auto: build the 3D view after every change, or only when Build is pressed
{
  const b = $('auto-build');
  const show = () => { b.classList.toggle('on', autoBuild); b.title = autoBuild ? 'The 3D view builds after every change. Click to build it only when you press Build' : 'The 3D view builds only when you press Build. Click to build it after every change'; };
  show();
  b.addEventListener('click', () => {
    autoBuild = !autoBuild; show();
    try { localStorage.setItem('btd-auto', autoBuild ? '1' : '0'); } catch { /* fine */ }
    if (!autoBuild) dropBuild();
    else if (stale && show3d) { stale = false; requestBuild(true); }
  });
}

// ---------- 3D view ----------
const view = $('view3d');
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
// (no more than twice the screen's pixels: a 3x phone screen drew 9 times as many as it needed)
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
view.append(renderer.domElement);
// (the graphics card taken away, as browsers do to a tab left in the background or when the driver restarts: said so in
// the view, and drawn again when it's given back, where the view stayed blank until the page was reloaded)
renderer.domElement.addEventListener('webglcontextlost', (e) => { e.preventDefault(); view.classList.add('lost'); });
renderer.domElement.addEventListener('webglcontextrestored', () => { view.classList.remove('lost'); redraw3d(); });
const scene = new THREE.Scene();
const cssColor = (v: string, fallback: string) => getComputedStyle(document.documentElement).getPropertyValue(v).trim() || fallback;
scene.background = new THREE.Color(cssColor('--view-bg', '#f4f4f2'));
const themeChanged = () => { scene.background = new THREE.Color(cssColor('--view-bg', '#f4f4f2')); redraw3d(); canvas?.draw(); };
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', themeChanged);
// Light or dark: the system's (default), or set from the toolbar (remembered)
{
  const btnT = $('theme'), modes = ['system', 'light', 'dark'] as const;
  const icon = { system: 'i-theme', light: 'i-sun', dark: 'i-moon' } as const, tip = { system: 'Light or dark: follows the system (click for light)', light: 'Light (click for dark)', dark: 'Dark (click to follow the system)' } as const;
  const apply = (m: typeof modes[number]) => {
    if (m === 'system') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = m;
    btnT.querySelector('use')!.setAttribute('href', `#${icon[m]}`); btnT.title = tip[m];
    btnT.querySelector('.theme-lbl')!.textContent = { system: 'Look: as the system', light: 'Look: light', dark: 'Look: dark' }[m];
    try { localStorage.setItem('btd-theme', m); } catch { /* fine */ }
    themeChanged();
  };
  let mode: typeof modes[number] = 'system';
  try { const v = localStorage.getItem('btd-theme'); if (v === 'light' || v === 'dark') mode = v; } catch { /* fine */ }
  btnT.addEventListener('click', () => { mode = modes[(modes.indexOf(mode) + 1) % 3]; apply(mode); });
  queueMicrotask(() => apply(mode));
}
const camera = new THREE.PerspectiveCamera(35, 1, 1, 10000);
camera.up.set(0, 0, 1);
const controls = new OrbitControls(camera, renderer.domElement);
// (drawn only when something's changed: drawing every frame regardless kept the page busy, and the plan's zoom lagged)
let dirty3d = true;
const redraw3d = () => { dirty3d = true; };
controls.addEventListener('change', redraw3d);
controls.zoomToCursor = true; // (zooming toward the mouse, as the plan does)
scene.add(new THREE.HemisphereLight(0xffffff, 0x777777, 2.2));
const sun = new THREE.DirectionalLight(0xffffff, 1.4); sun.position.set(300, -400, 700); scene.add(sun);
const under = new THREE.DirectionalLight(0xffffff, 0.9); under.position.set(-300, 400, -700); scene.add(under);
let meshes: THREE.Mesh[] = [], framed = false;
let lastNames = '';
const sphereOf = () => new THREE.Box3().setFromObject(group).getBoundingSphere(new THREE.Sphere());
const group = new THREE.Group();
scene.add(group);
// (one material a colour, shared: a big layout's hundreds of parts drew with as many materials, each its own draw state;
// Lambert's shading, lighter to draw than the physically based one, as these flat colours need)
const materials = new Map<number, THREE.MeshLambertMaterial>();
const materialOf = (color: number) => { let m = materials.get(color); if (!m) { m = new THREE.MeshLambertMaterial({ color }); materials.set(color, m); } return m; };

/** Show the pieces as assembled: the track grey, moving parts in their colours. */
// What the 3D view shows (Track, Points, Throws, Levers buttons), remembered.
const shown = new Set(['track', 'bought', 'points', 'throw', 'lever', 'supports']);
// (saved before there was a Bought button: bought parts shown)
try { const v = localStorage.getItem('btd-shown'); if (v) { const ks = JSON.parse(v) as string[]; shown.clear(); for (const k of ks) shown.add(k); if (!localStorage.getItem('btd-shown-bought')) shown.add('bought'); } } catch { /* fine */ }
const kindOf = (name: string) => (/lid/.test(name) ? 'cassette' : /bracket/.test(name) ? 'bracket' : /lever/.test(name) ? 'lever' : /throw/.test(name) ? 'throw' : /points/.test(name) ? 'points' : 'track');
let meshKinds: string[] = [];
// Exploded view: each part pulled out from the middle (the moving parts lifted too), to see where they separate.
let meshCentres: THREE.Vector3[] = [];
const explodeEl = $<HTMLInputElement>('explode');
// ---------- throwing switches in the 3D view (display only: throwview.ts) ----------
// A tap or click on a set of points' moving parts in the 3D view, Throw in its Trackwork row, or the touch bar's Throw
// with its track selected: its blades, slider and lever go over to its next route, and the route it's now set for is
// picked out (a green band in the 3D view and on the plan). The parts' files and the build are as they were.
/** each thrown set's place now, by its points' key (none: as assembled, set for its right-hand route) */
const thrown = new Map<string, number>();
let throwSetsNow = new Map<string, ThrowSet>();
/** sets on their way over: each lever from where it was to where it's going, since t0 */
const throwAnim = new Map<string, { from: number[]; to: number[]; t0: number }>();
const THROW_MS = 450;
const builtPoints = (key: string) => (canvas?.overlay?.items ?? []).filter((it) => it.kind === 'points' && it.key === key && !it.off && !it.cand);
const waysOf = (key: string) => new Set(builtPoints(key).flatMap((it) => it.routes ?? [])).size;
/** how far over each of a set's levers is now (part way, while it moves) */
function leversAt(st: ThrowSet, now = performance.now()): number[] {
  const a = throwAnim.get(st.key), at = st.places[thrown.get(st.key) ?? 0] ?? st.places[0];
  if (!a) return at;
  const u = Math.min(1, (now - a.t0) / THROW_MS), e = u * u * (3 - 2 * u);
  return a.to.map((v, k) => (a.from[k] ?? v) + (v - (a.from[k] ?? v)) * e);
}
const setRoutesOf = (key: string) => setRoutes(builtPoints(key), toRoutes(design));
/** The route a set is set for now (its name), if it's been thrown. */
const setFor = (key: string) => { const st = throwSetsNow.get(key), rs = st ? setRoutesOf(key) : []; return st && rs.length === st.places.length ? rs[thrown.get(key) ?? 0] : undefined; };
const throwMarks = new THREE.Group();
scene.add(throwMarks);
function markThrown() {
  for (const m of [...throwMarks.children]) { throwMarks.remove(m); (m as THREE.Mesh).geometry.dispose(); }
  const lines: [number, number][][] = [];
  for (const key of thrown.keys()) {
    const r = setFor(key);
    if (!r) continue;
    lines.push(r.line);
    // (a flat band along the route's middle, just over the sleepers)
    const pos: number[] = [], hw = 3, z = 3.6;
    for (let k = 0; k + 1 < r.line.length; k++) {
      const [a, b] = [r.line[k], r.line[k + 1]], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, n = [-(b[1] - a[1]) / l * hw, (b[0] - a[0]) / l * hw];
      pos.push(a[0] - n[0], a[1] - n[1], z, b[0] - n[0], b[1] - n[1], z, b[0] + n[0], b[1] + n[1], z, a[0] - n[0], a[1] - n[1], z, b[0] + n[0], b[1] + n[1], z, a[0] + n[0], a[1] + n[1], z);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    throwMarks.add(new THREE.Mesh(g, throwMat));
  }
  if (canvas) { canvas.setRoutes = lines; canvas.draw(); }
}
const throwMat = new THREE.MeshBasicMaterial({ color: 0x2e9e5b, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthTest: false });
/** Each moving part's mesh where its set is now (over where Explode has put it). */
function applyThrows() {
  const now = performance.now();
  for (const st of throwSetsNow.values()) {
    const fr = leversAt(st, now);
    st.groups.forEach((g, gi) => {
      const by = g.map((k) => pieces[k]?.hinge?.by).find((v) => v !== undefined);
      for (const k of g) {
        const m = meshes[k], p = pieces[k];
        if (!m || !p) continue;
        const mv = moveOf(p, fr[gi] ?? 0, by, st.half), q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(...mv.axis).normalize(), THREE.MathUtils.degToRad(mv.deg));
        const c = new THREE.Vector3(...mv.about), ex = (m.userData.ex as THREE.Vector3 | undefined) ?? new THREE.Vector3();
        m.quaternion.copy(q);
        m.position.copy(c).sub(c.clone().applyQuaternion(q)).add(new THREE.Vector3(...mv.shift)).add(ex);
      }
    });
  }
  for (const [key, a] of throwAnim) if (now - a.t0 >= THROW_MS) throwAnim.delete(key);
  redraw3d();
}
/** The sets there are to throw now (after a build): those thrown before stay as they were, where they still are. */
function refreshThrows() {
  throwSetsNow = throwSets(pieces, waysOf);
  throwAnim.clear();
  for (const [key, at] of [...thrown]) { const st = throwSetsNow.get(key); if (!st || at >= st.places.length) thrown.delete(key); }
  const note = $('throw-note');
  note.hidden = !throwSetsNow.size;
  note.textContent = finger() ? 'Tap a switch\'s points, slider or lever to throw it.' : 'Click a switch\'s points, slider or lever to throw it.';
  markThrown();
}
/** Throw a set of points to its next route (and, a double slip's, its mate at the same end with it). Returns what it's set for now. */
function throwPoints(key: string, place?: number, withMate = true): string | undefined {
  const st = throwSetsNow.get(key);
  if (!st) return undefined;
  const from = leversAt(st), to = place ?? nextPlace(thrown.get(key) ?? 0, st.places.length);
  thrown.set(key, to);
  throwAnim.set(key, { from, to: st.places[to], t0: matchMedia('(prefers-reduced-motion: reduce)').matches ? -THROW_MS : performance.now() });
  const mate = withMate ? builtPoints(key).map((it) => it.mate).find((m) => m && throwSetsNow.has(m)) : undefined;
  if (mate) throwPoints(mate, Math.min(to, throwSetsNow.get(mate)!.places.length - 1), false);
  if (withMate) { markThrown(); applyThrows(); if (twReady) { twSig = ''; renderTrackwork(twList); } const r = setFor(key); canvas?.say(r ? `Points set for ${r.id}${mate ? ' (both sets at this end of the slip)' : ''}` : 'Points thrown', 2500); }
  return setFor(key)?.id;
}
// (a tap or click in the 3D view on a set's moving part, or near one for a finger: not a drag, which turns the view)
{
  const ray = new THREE.Raycaster(), el = renderer.domElement;
  let down: { x: number; y: number; t: number; id: number } | undefined, fingers = 0;
  const setAt = (x: number, y: number, coarse: boolean): string | undefined => {
    const r = el.getBoundingClientRect(), keyOf = new Map<THREE.Object3D, string>();
    for (const st of throwSetsNow.values()) for (const g of st.groups) for (const k of g) if (meshes[k]?.visible) keyOf.set(meshes[k], st.key);
    if (!keyOf.size) return undefined;
    ray.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1), camera);
    const hit = ray.intersectObjects([...keyOf.keys()], false)[0];
    if (hit) return keyOf.get(hit.object);
    // (near one: within a finger's reach of a moving part's middle, 20 px (a 40 px target); 10 for a mouse)
    let best: string | undefined, bestD = coarse ? 20 : 10;
    for (const [m, key] of keyOf) {
      const c = new THREE.Box3().setFromObject(m).getCenter(new THREE.Vector3()).project(camera);
      if (c.z > 1) continue;
      const d = Math.hypot((c.x * 0.5 + 0.5) * r.width + r.left - x, (-c.y * 0.5 + 0.5) * r.height + r.top - y);
      if (d < bestD) { bestD = d; best = key; }
    }
    return best;
  };
  el.addEventListener('pointerdown', (e) => { fingers++; down = fingers === 1 && e.button === 0 ? { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId } : undefined; });
  const up = (e: PointerEvent, tap: boolean) => {
    fingers = Math.max(0, fingers - 1);
    const d = down; if (d?.id === e.pointerId) down = undefined;
    if (!tap || !d || d.id !== e.pointerId || Math.hypot(e.clientX - d.x, e.clientY - d.y) > (e.pointerType === 'mouse' ? 4 : 10) || performance.now() - d.t > 600) return;
    const key = setAt(e.clientX, e.clientY, e.pointerType !== 'mouse');
    if (key) throwPoints(key);
  };
  el.addEventListener('pointerup', (e) => up(e, true));
  el.addEventListener('pointercancel', (e) => up(e, false));
  // (for the smoke tests: the sets, where each is, where to tap one on the screen, and a part's mesh's place)
  (window as unknown as { btdThrow: unknown }).btdThrow = {
    sets: () => [...throwSetsNow.values()].map((st) => ({ key: st.key, places: st.places.length, at: thrown.get(st.key) ?? 0, moving: throwAnim.has(st.key), setFor: setFor(st.key)?.id, routes: setRoutesOf(st.key).map((r) => r.id) })),
    tapAt: (key: string) => { const st = throwSetsNow.get(key), k = st?.groups[0].find((i) => pieces[i]?.turn) ?? st?.groups[0][0]; if (k === undefined || !meshes[k]) return undefined; const r = el.getBoundingClientRect(), c = new THREE.Box3().setFromObject(meshes[k]).getCenter(new THREE.Vector3()).project(camera); return [(c.x * 0.5 + 0.5) * r.width + r.left, (-c.y * 0.5 + 0.5) * r.height + r.top]; },
    part: (name: string) => { const k = pieces.findIndex((p) => p.name === name), m = meshes[k]; return m ? [...m.position.toArray(), ...m.quaternion.toArray()].map((v) => +v.toFixed(4)) : undefined; },
    throw: (key: string) => throwPoints(key),
    names: () => pieces.filter((p) => p.set).map((p) => p.name),
  };
}
function applyExplode() {
  redraw3d();
  const e = Number(explodeEl.value), all = new THREE.Vector3();
  meshCentres.forEach((c) => all.add(c)); if (meshCentres.length) all.divideScalar(meshCentres.length);
  // (track parts spread out from the middle; each moving part goes with the track part it sits in, and lifts straight up out of it)
  const boxes = meshes.map((m) => m.geometry.boundingBox!);
  const spread = (k: number) => new THREE.Vector3((meshCentres[k].x - all.x) * e * 0.5, (meshCentres[k].y - all.y) * e * 0.5, 0);
  const trackIdx = meshKinds.map((kd, k) => (kd === 'track' ? k : -1)).filter((k) => k >= 0);
  meshes.forEach((m, k) => {
    if (meshKinds[k] === 'track') { m.position.copy(spread(k)); return; }
    const c = meshCentres[k];
    let host = trackIdx.find((t) => c.x >= boxes[t].min.x && c.x <= boxes[t].max.x && c.y >= boxes[t].min.y && c.y <= boxes[t].max.y);
    if (host === undefined) host = trackIdx.reduce((best, t) => (best < 0 || meshCentres[t].distanceTo(c) < meshCentres[best].distanceTo(c) ? t : best), -1);
    const off = host !== undefined && host >= 0 ? spread(host) : spread(k);
    // (as they're put together, each lifted clear of the last: the plate-style slider down into its opening, then the
    // blades on it, the bracket on its studs, the lever into it; on tines, the slider and points from underneath,
    // or with the layered points from above under the lid)
    const fdb = design.options?.mechStyle !== 'tines';
    const fromTop = design.options?.pointsModule === 'layers' && (design.options?.ballast ?? 'none') !== 'none';
    // (bought track lifted off the printed ballast it sits in)
    const lift: Record<string, number> = fdb ? { throw: 35, points: 70, hold: 90, cassette: 90, bracket: 50, lever: 110, bought: 40 }
      : { throw: fromTop ? 15 : -30, points: fromTop ? 25 : -18, cassette: 45, bracket: 30, lever: 60, bought: 40 };
    m.position.set(off.x, off.y, e * (lift[meshKinds[k]] ?? 40));
  });
  // (and the thrown points' parts turned, slid and swung from there)
  for (const m of meshes) { m.userData.ex = m.position.clone(); m.quaternion.identity(); }
  applyThrows();
}
explodeEl.addEventListener('input', applyExplode);
// The 3D view's colours: what each colour of the parts shown is (only those there are).
const COLOURS: [number, string][] = [
  [0x6f7780, 'printed track and ballast'], [0x9aa3ad, 'printed monorail track'], [0x5a6470, 'pillars and supports under raised track'], [0x4682b4, 'points (blades), monorail frame'],
  [0xc0392b, 'points spring'], [0xe8892b, 'throw'], [0xd4af37, 'lever'], [0x8a8f99, 'throw bracket'],
  [LEGO_COLOR, 'LEGO\'s (bought, not printed)'], [BRICKTRACKS_COLOR, 'BrickTracks\' (bought, not printed)'],
];
function showColours(list: Piece[]) {
  const there = new Set(list.map((p) => p.color)), rows = $('legend3d-rows');
  const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;
  const items = COLOURS.filter(([c]) => there.has(c)).map(([c, t]) => [hex(c), t]);
  for (const c of there) if (!COLOURS.some(([k]) => k === c)) items.push([hex(c), 'other parts']);
  if (list.some((p) => p.supports?.length)) items.push(['#e0a030', 'breakaway print supports']);
  rows.replaceChildren(...items.map(([c, t]) => { const r = document.createElement('span'), i = document.createElement('i'); i.style.background = c; r.append(i, t); return r; }));
  $('legend3d').hidden = !items.length;
}
// (shut to start with, as the plan's)
const fold3d = (on: boolean) => { $('legend3d').classList.toggle('folded', on); $('legend3d-fold').classList.toggle('on', !on); $('legend3d-fold').setAttribute('aria-expanded', String(!on)); try { localStorage.setItem('btd-legend3d', on ? '0' : '1'); } catch { /* fine */ } };
{ let open = false; try { open = localStorage.getItem('btd-legend3d') === '1' && !finger(); } catch { /* fine */ } fold3d(!open); }
$('legend3d-fold').addEventListener('click', () => fold3d(!$('legend3d').classList.contains('folded')));
const showKind = (k: string) => (k === 'cassette' ? 'track' : k === 'bracket' ? 'lever' : k);
function applyShown() {
  redraw3d();
  meshes.forEach((m, k) => { m.visible = shown.has(showKind(meshKinds[k])); const sp = m.getObjectByName('supports'); if (sp) sp.visible = shown.has('supports'); });
  // (only the buttons for parts there are; Explode only with parts to pull apart)
  const kinds = new Set(meshKinds.map(showKind));
  document.querySelectorAll<HTMLButtonElement>('#show-row .show').forEach((b) => { b.classList.toggle('on', shown.has(b.dataset.show!)); if (b.dataset.show !== 'supports') b.hidden = !kinds.has(b.dataset.show!) || kinds.size < 2; });
  $('show-supports').hidden = !meshes.some((m) => m.getObjectByName('supports'));
  explodeEl.disabled = meshes.length < 2; explodeEl.parentElement!.title = meshes.length < 2 ? 'One part: nothing to pull apart' : 'Pull the parts apart to see where they separate';
  for (const id of ['view-top', 'view-under', 'view-frame']) $<HTMLButtonElement>(id).disabled = !meshes.length;
}
document.querySelectorAll<HTMLButtonElement>('#show-row .show').forEach((b) => b.addEventListener('click', () => {
  const k = b.dataset.show!; if (shown.has(k)) shown.delete(k); else shown.add(k);
  try { localStorage.setItem('btd-shown', JSON.stringify([...shown])); localStorage.setItem('btd-shown-bought', '1'); } catch { /* fine */ }
  applyShown();
}));
applyShown();
// What's wrong (the build's issues, where they are): red rings round them in the 3D view too, as on the plan, a
// post up from each so it's seen over the track.
const issueGroup = new THREE.Group();
scene.add(issueGroup);
function showIssues(list: { at: [number, number]; r: number; area?: boolean }[]) {
  for (const m of [...issueGroup.children]) { issueGroup.remove(m); const mm = m as THREE.Mesh; mm.geometry.dispose(); (mm.material as THREE.Material).dispose(); }
  const top = meshes.length ? new THREE.Box3().setFromObject(group).max.z : 10;
  for (const is of list) {
    // (a small ring on the spot, the post standing on it: a ring as wide as the warning's reach said nothing of where)
    const r = is.area ? Math.max(8, is.r) : Math.min(Math.max(6, is.r), ISSUE_R), mat = () => new THREE.MeshBasicMaterial({ color: 0xe02828, transparent: true, opacity: 0.9, depthTest: false });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(r, is.area ? Math.max(0.8, r / 60) : 1.2, 8, 64), mat());
    ring.position.set(is.at[0], is.at[1], top + 1);
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.8, 30, 8), mat());
    post.rotation.x = Math.PI / 2; post.position.set(is.at[0], is.at[1], top + 16);
    const head = new THREE.Mesh(new THREE.SphereGeometry(3, 16, 12), mat());
    head.position.set(is.at[0], is.at[1], top + 32);
    for (const m of [ring, post, head]) { m.renderOrder = 10; issueGroup.add(m); }
  }
  redraw3d();
}
function showPieces(list: Piece[]) {
  for (const m of meshes) { group.remove(m); m.traverse((o) => { const mm = o as THREE.Mesh; if (mm.geometry) mm.geometry.dispose(); }); }
  meshes = list.map((p) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(p.positions, 3));
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, materialOf(p.color));
    // (its breakaway print supports, in their own colour, shown or hidden with the Supports button; they move with it)
    if (p.supports?.length) {
      const sg = new THREE.BufferGeometry();
      sg.setAttribute('position', new THREE.BufferAttribute(p.supports, 3));
      sg.computeVertexNormals();
      const sm = new THREE.Mesh(sg, materialOf(0xe0a030));
      sm.name = 'supports';
      m.add(sm);
    }
    group.add(m);
    return m;
  });
  meshKinds = list.map((p) => (p.lego ? 'bought' : kindOf(p.name)));
  showColours(list);
  meshCentres = meshes.map((m) => { m.geometry.computeBoundingBox(); return m.geometry.boundingBox!.getCenter(new THREE.Vector3()); });
  refreshThrows();
  applyShown(); applyExplode();
  if (!list.length) { framed = false; lastNames = ''; lastSphere = undefined; return; } // (nothing to frame: frame the next pieces afresh)
  const bs = sphereOf();
  // (a different set of pieces, e.g. a switch appearing: frame again)
  const names = list.map((p) => p.name).join();
  if (names !== lastNames) { lastNames = names; lastSphere = undefined; }
  // Frame the piece the first time, and again when it has grown, shrunk or
  // moved a lot, keeping the direction you are looking from.
  const moved = !lastSphere || bs.center.distanceTo(lastSphere.center) > lastSphere.radius * 0.35
    || Math.abs(bs.radius - lastSphere.radius) > lastSphere.radius * 0.35;
  if (!framed || moved) frame(bs, framed);
  framed = true;
}
let lastSphere: THREE.Sphere | undefined;
function frame(bs: THREE.Sphere, keepDirection: boolean) {
  const dir = keepDirection ? camera.position.clone().sub(controls.target).normalize() : new THREE.Vector3(0.6, -1.2, 1.1).normalize();
  controls.target.copy(bs.center);
  camera.position.copy(bs.center).add(dir.multiplyScalar(bs.radius / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2)) * Math.max(1, 1 / camera.aspect)));
  controls.update();
  lastSphere = bs.clone();
}
function resize() {
  const { clientWidth: w, clientHeight: h } = view;
  renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); redraw3d();
}
new ResizeObserver(resize).observe(view);
// Top or underside view, from the side you're looking from.
const look = (under: boolean) => {
  if (!meshes.length) return; const bs = sphereOf();
  const d = camera.position.clone().sub(controls.target);
  d.z = Math.abs(d.z) * (under ? -1 : 1);
  // (a layout longer than it's wide is turned so its long side runs across the view, not up it)
  const box = new THREE.Box3();
  for (const m of meshes) box.expandByObject(m);
  const sx = box.max.x - box.min.x, sy = box.max.y - box.min.y, h = Math.max(Math.hypot(d.x, d.y), 1e-3 * d.length());
  if (sy > sx * 1.15) { d.x = under ? h : -h; d.y = 0; }
  else if (sx > sy * 1.15) { d.x = 0; d.y = -h; }
  else if (Math.hypot(d.x, d.y) < 1e-6) d.y = -1;
  camera.position.copy(controls.target).add(d);
  frame(bs, true);
};
$('view-top').addEventListener('click', () => look(false));
$('view-under').addEventListener('click', () => look(true));
$('view-frame').addEventListener('click', () => { if (meshes.length) frame(sphereOf(), true); });
renderer.domElement.addEventListener('dblclick', () => { if (meshes.length) frame(sphereOf(), true); });
renderer.setAnimationLoop(() => { if (throwAnim.size) applyThrows(); if (!dirty3d) return; dirty3d = false; renderer.render(scene, camera); });

// ---------- toolbar ----------
// The template browser (a dialog: templatebrowser.ts) picks one; it replaces the design, after asking if the design has changes in no file.
/** Where My templates are kept: IndexedDB with a copy in memory (minestore.ts), localStorage without it, or none where the browser won't give either. */
let mineKept: StorageLike | undefined;
const mineReady = openMineStore((why) => canvas.say(`A template change wasn't kept: ${why}`)).then((st) => { mineKept = st; }, () => { mineKept = undefined; });
const mineStore = (): StorageLike | undefined => mineKept;
const templateByName = (name: string): Design | undefined => (name.startsWith('mine:') ? listMine(mineStore()).entries.find((m) => `mine:${m.id}` === name)?.design : TEMPLATES[name]);
/** A design (or part of one) kept as a template under a name asked for: undefined when saved, else why not. */
function saveAsTemplate(d: Design, def: string): string | undefined {
  if (!d.routes.length && !d.tables?.length) return 'there is nothing on the plan to keep';
  const name = prompt('Name the template (it is kept in this browser, under Templates › My templates):', def);
  if (name === null) return undefined;
  const res = saveMine(mineStore(), name, d);
  if (!res.ok) return res.why;
  canvas.say(`Saved as the template "${res.name}" (Templates › My templates)`);
  return undefined;
}
initTemplateBrowser(async (name) => {
  if (!templateByName(name) || !(await mayReplace())) return false;
  design = withFits(myFits(), structuredClone(templateByName(name)!)); replaced(); framed = false; changed(true); markClean(); canvas.fit();
  return true;
}, (name) => {
  // (Add to design: the template follows the pointer, a click puts it down; with a route selected, it starts on that route's open end)
  const t = templateByName(name);
  if (!t) return false;
  const sel = selected();
  const onto = sel.length === 1 ? openEnds([design.routes[sel[0]]]).sort((a, b) => Number(b.end === 'end') - Number(a.end === 'end'))[0] : undefined;
  const mine = onto && openEnds(design.routes).find((e) => e.route === onto.route && e.end === onto.end);
  placingPart = false; setMode('select'); canvas.startPlacing(structuredClone(t), mine);
  return true;
}, {
  storage: mineStore, ready: mineReady,
  saveWhole: () => saveAsTemplate(design, design.name || design.routes[0]?.name || 'My design'),
  ask: (text, yes, no) => ask(text, yes, no),
  askName: (label, def) => prompt(label, def),
}, () => design.routes.length > 0);
$('add-route').addEventListener('click', () => {
  design.routes.push({ name: nextName(), ...freeStart(design), segs: [{ kind: 'straight', studs: 16 }] });
  canvas.setSelection([design.routes.length - 1]); // (its card open, to type its numbers)
  changed(true);
});
/** The legend: only what's on the plan now. */
function updateLegend() {
  const o = canvas?.overlay, its = o?.items ?? [];
  const has = (k: string) => its.some((it) => it.kind === k);
  const show = (id: string, on: boolean) => { const el = document.getElementById(id); if (el) el.hidden = !on; };
  show('legend-ballast', (design.options?.ballast ?? 'none') !== 'none');
  show('legend-baseplate', (design.options?.baseplate ?? 0) > 0);
  show('legend-tables', !!design.tables?.length);
  show('legend-jointcuts', !!o?.jointCuts?.some((q) => q.made));
  show('legend-grooves', !!o?.grooves.length); show('legend-checks', !!o?.checkRails.length); show('legend-crossings', !!o?.crossings.length);
  show('legend-points', its.some((it) => it.kind === 'points' && !it.off && !it.cand));
  show('legend-points-off', its.some((it) => it.kind === 'points' && it.off));
  show('legend-points-cand', its.some((it) => it.kind === 'points' && it.cand));
  show('legend-edited', Object.values(design.trackwork ?? {}).some((g) => Object.values(g ?? {}).some(isEdit)));
  // (with the expert tools shown: what the marks made by hand are)
  show('legend-cuts', expertTools && (design.routes.some((r) => r.cuts?.length) || !!design.expert?.cutPaths?.length));
  show('legend-byhand', expertTools && (design.routes.some((r) => r.sleeperEdits?.length || r.railEdits) || !!design.expert?.shared?.length));
  show('legend-studsoff', expertTools && (canvas.pick === 'studs' || !!design.expert?.studsOff?.length));
  show('legend-mono-points', !!(o as { monoPoints?: unknown[] } | undefined)?.monoPoints?.length);
  show('legend-levers', has('throw'));
  show('legend-grip', !!o?.grips?.length);
  show('legend-hint', [...document.querySelectorAll<HTMLElement>('#legend-rows [data-layer]')].some((el) => !el.hidden));
}
/** A different design (a template, a file, undo or redo): the toolbar and the forms show it, nothing selected. */
function replaced() {
  canvas.letGo(); canvas.setSelection([]); openCards.clear(); twSig = ''; renderOptions(); noteHandCuts(); noteStretches(); noteSleepers(); noteRails(); noteCutPaths();
}

const download = (blob: Blob, name: string) => {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
// One piece: its STL; several (a switch and its moving parts): a zip of them. (Not the pieces that are LEGO's own: the LEGO parts list has those.)
$('export-stl').addEventListener('click', () => {
  if (!pieces.length || building || stale) return;
  if (!design.name && !askName()) return;
  const d = stlDownload(pieces, fileBase(), design.kit);
  if (d) download(new Blob([d.data as BlobPart], { type: d.type }), d.name);
});
// The parts as one 3MF: packed onto the print bed's size (Settings), a big part alone on its bed, small ones together.
const bedSize = (): [number, number] => { const o = { ...OPTION_DEFAULTS, ...design.options } as PieceOptions; return [o.printBedX, o.printBedY]; };
$('export-3mf').addEventListener('click', () => {
  if (!pieces.length || building || stale) return;
  if (!design.name && !askName()) return;
  const d = threeMfDownload(pieces, fileBase(), bedSize());
  if (d) download(new Blob([d.data as BlobPart], { type: d.type }), d.name);
});
// The parts to a slicer through Prusa's import (slicer.printables.com/developers/import): one STL, or a 3MF of them
// all. EasyPrint: a form posted to a new tab, which lands in EasyPrint with them loaded. PrusaSlicer: uploaded first,
// then its link (prusaslicer://) opened. Only on these clicks does anything leave the browser.
const PRUSA_IMPORT = 'https://slicer.printables.com/import';
const APP_URL = 'https://aronwk-aaron.github.io/brick-track-designer/';
function sliceFile(): File | undefined {
  if (!pieces.length || building || stale) return undefined;
  const d = sliceDownload(pieces, fileBase(), bedSize());
  return d && new File([d.data as BlobPart], d.name, { type: d.type });
}
$('print-easyprint').addEventListener('click', () => {
  const file = sliceFile();
  if (!file) return;
  const form = document.createElement('form');
  form.method = 'POST'; form.action = PRUSA_IMPORT; form.enctype = 'multipart/form-data'; form.target = '_blank'; form.hidden = true;
  const field = (name: string, value: string | File) => {
    const input = document.createElement('input'); input.name = name;
    if (typeof value === 'string') { input.type = 'hidden'; input.value = value; } else { input.type = 'file'; const dt = new DataTransfer(); dt.items.add(value); input.files = dt.files; }
    form.appendChild(input);
  };
  field('file', file); field('file_source_name', 'Brick Track Designer'); field('file_source_url', APP_URL);
  document.body.appendChild(form); form.submit(); form.remove();
});
// (the desktop slicers are for Windows, macOS and Linux only: not offered on a phone or tablet)
const desktop = !/Android|iPhone|iPad|iPod/i.test(navigator.userAgent) && !(/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
// A desktop slicer: the parts uploaded to Prusa's import (kept there half an hour), then the slicer's own link opened,
// which downloads them from there. PrusaSlicer's link is the import's own (its handler takes only Prusa's hosts);
// OrcaSlicer's and Bambu Studio's are their open?file= links, as Printables' and MakerWorld's buttons use.
const SLICERS: [id: string, name: string, link: (j: { file_url: string; prusaslicer_url: string }) => string][] = [
  ['print-prusaslicer', 'PrusaSlicer', (j) => j.prusaslicer_url],
  ['print-orcaslicer', 'OrcaSlicer', (j) => `orcaslicer://open?file=${encodeURIComponent(j.file_url)}`],
  ['print-bambustudio', 'Bambu Studio', (j) => `bambustudio://open?file=${encodeURIComponent(j.file_url)}`],
];
for (const [id, name, link] of SLICERS) {
  $(id).hidden = !desktop;
  $(id).addEventListener('click', async () => {
    const file = sliceFile();
    if (!file) return;
    const info = infoEl.textContent ?? '';
    setStatus(info, `Sending the parts to ${name}…`, false, true);
    try {
      const body = new FormData(); body.append('file', file); body.append('file_source_name', 'Brick Track Designer'); body.append('file_source_url', APP_URL);
      const r = await fetch(PRUSA_IMPORT, { method: 'POST', headers: { Accept: 'application/json' }, body });
      const j = await r.json() as { file_url?: string; prusaslicer_url?: string; error?: string; details?: string };
      if (!r.ok || !j.file_url || !j.prusaslicer_url) throw new Error(j.error ? `${j.error}${j.details ? ` (${j.details})` : ''}` : `HTTP ${r.status}`);
      const a = document.createElement('a'); a.href = link({ file_url: j.file_url, prusaslicer_url: j.prusaslicer_url }); a.click();
      setStatus(info);
    } catch (err) { setStatus(info, `Couldn't send the parts to ${name}: ${err instanceof Error ? err.message : err}`); }
  });
}
// The LEGO parts the design uses instead of printing (plain straights as LEGO track, their ballast as plates): a list,
// and a BrickLink wanted list to upload, in a zip.
$('export-lego').addEventListener('click', () => {
  if (!pieces.length || building || stale) return;
  if (!design.name && !askName()) return;
  const d = partsDownload(pieces, fileBase());
  if (d) download(new Blob([d.data as BlobPart], { type: d.type }), d.name);
});
// The parts list, on screen: what to buy (as the download has it) and what to print, by kind.
const partsDlg = $<HTMLDialogElement>('parts-dlg');
const esc = (t: string) => t.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]!);
$('parts-open').addEventListener('click', () => {
  if (!pieces.length || building || stale) return;
  const buy = legoParts(pieces), printed = pieces.filter((p) => !p.lego);
  // (with tables: what goes on each, by where each part's middle is; bought and printed parts)
  const byTable = () => {
    const ts = design.tables ?? [];
    if (!ts.length) return [];
    const groups = new Map<number, Piece[]>();
    for (const p of pieces) {
      let x = 0, y = 0; const n = p.positions.length / 3;
      for (let i = 0; i < p.positions.length; i += 3) { x += p.positions[i]; y += p.positions[i + 1]; }
      const k = tableAt(ts, [x / n, y / n]);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k)!.push(p);
    }
    const name = (k: number) => (k < 0 ? 'On no table' : ts[k].name || `Table ${k + 1}`);
    return ['<h3>By table</h3>', ...[...groups].sort((a, b) => (a[0] < 0 ? 1 : b[0] < 0 ? -1 : a[0] - b[0])).map(([k, ps]) => {
      const bought = legoParts(ps), np = ps.filter((p) => !p.lego).length;
      return `<p><b>${esc(name(k))}</b>: ${bought.map((p) => `${p.qty} × ${esc(p.part)}`).join(', ') || 'nothing bought'}; ${np} printed part${np === 1 ? '' : 's'}.</p>`;
    })];
  };
  // (printed parts by kind: their names without the numbers, as track, track-ballast, points-a)
  const kinds = printedKinds(printed);
  const from = (p: LegoPart) => (p.shop === 'bricktracks' ? 'BrickTracks' : 'LEGO (BrickLink)');
  $('parts-body').innerHTML = [
    '<h3>To buy</h3>',
    buy.length ? `<table><tr><th class="n">Qty</th><th>Part</th><th>Name</th><th>From</th></tr>${[...buy].sort((a, b) => from(a).localeCompare(from(b)) || b.qty - a.qty).map((p) => `<tr><td class="n">${p.qty}</td><td>${esc(p.part)}</td><td>${esc(p.name)}</td><td>${from(p)}</td></tr>`).join('')}</table>`
      : '<p>Nothing: every piece is printed (Settings: Bought track).</p>',
    '<h3>To print</h3>',
    printed.length ? `<table><tr><th class="n">Qty</th><th>Part</th><th>Its files' names have</th></tr>${kinds.map(([k, n]) => `<tr><td class="n">${n}</td><td>${esc(plainKind(k))}</td><td>${esc(k)}</td></tr>`).join('')}</table><p>${printed.length} part${printed.length === 1 ? '' : 's'} in all: the STL download has them.</p>`
      : '<p>Nothing: every piece is bought.</p>',
    ...byTable(),
  ].join('');
  $<HTMLButtonElement>('export-lego').disabled = !buy.length;
  partsDlg.showModal();
});
$('parts-close').addEventListener('click', () => partsDlg.close());
partsDlg.addEventListener('click', (e) => { if (e.target === partsDlg) partsDlg.close(); });
// The parts as a parts library for the layout designer (layoutparts.ts): a zip of the library's folder and a README.
$('export-layout').addEventListener('click', () => {
  if (!pieces.length || building || stale) return;
  if (!design.name && !askName()) return;
  try {
    const x = layoutParts(design, pieces.filter((p) => p.positions.length), fileBase());
    download(new Blob([zip(x.files) as BlobPart], { type: 'application/zip' }), `${fileBase()}-layout-parts.zip`);
  } catch (err) { setStatus(infoEl.textContent ?? '', `Couldn't make the layout parts: ${err instanceof Error ? err.message : err}`); }
});
// The design's name (asked on Save): what it saves and downloads under.
const fileBase = () => fileBaseOf(design.name);
/** Save the design as a file. Its name is asked for the first time, and kept: after that it saves under it at once (as: asked again, to save under another). */
/** Ask the design's name (the Save flow's): kept, so no download asks again. False if it was turned down. */
function askName(): boolean {
  const name = prompt('Name the design (its files are named after it):', design.name || 'track-piece');
  if (name === null) return false;
  // (the name isn't the track: kept, without a rebuild or an undo step)
  design.name = name.trim() || undefined; history.amend(JSON.stringify(design)); save(); showSaveName();
  return true;
}
function saveFile(as = false) {
  if ((as || !design.name) && !askName()) return;
  download(new Blob([JSON.stringify(design, null, 2)], { type: 'application/json' }), `${fileBase()}.btd.json`);
  markClean(); showSaveName();
}
$('rename').addEventListener('click', () => { if (askName()) canvas.draw(); });
/** The bar says what the design's called, and whether a file has it as it is. */
function showDesign() {
  $('design-name').textContent = design.name || 'Untitled design';
  $('saved').textContent = !design.routes.length && !design.tables?.length ? '' : hasUnsaved() ? 'Not saved to a file' : 'Saved';
}
const showSaveName = () => { showDesign(); $('save').title = `${design.name ? `Save the design as ${fileBase()}.btd.json (Ctrl+S). Shift+click, or Ctrl+Shift+S: under another name` : 'Save the design as a file (Ctrl+S): asks its name the first time'}; it's also kept in this browser as you work`; };
$('save').addEventListener('click', (e) => saveFile(e.shiftKey));
$('save-as').addEventListener('click', () => saveFile(true));
const loadInput = $<HTMLInputElement>('load-file');
$('load').addEventListener('click', () => loadInput.click());
loadInput.addEventListener('change', async () => {
  const f = loadInput.files?.[0]; if (!f) return;
  try {
    // (checked before it's taken: a file that isn't a design, or a damaged one, leaves the design there is as it was)
    let d0: unknown, view: Report | undefined;
    // (a problem report's zip: its design, and the view it was seen in)
    const bytes = new Uint8Array(await f.arrayBuffer());
    if (isZip(bytes)) { const r = readReportZip(bytes); d0 = r.design; view = r.report; }
    else { try { d0 = JSON.parse(new TextDecoder().decode(bytes)); } catch { throw new Error("it isn't a track design (.btd.json) or a problem report (.zip): the file is cut short or isn't JSON"); } }
    const d = readDesign(d0);
    if (!(await mayReplace())) { loadInput.value = ''; return; }
    design = d; replaced(); framed = false; changed(true); markClean(); canvas.fit();
    pendingView = view;
  } catch (err) { setStatus('', `Couldn't open ${f.name}: ${err instanceof Error ? err.message : err}`); }
  loadInput.value = '';
});

// ---------- the track canvas ----------
const hintEl = $('hint'), coordsEl = $('coords');
const radiusSel = $<HTMLSelectElement>('radius');
radiusSel.append(new Option('Curves: free', '-1', true, true));
radiusSel.append(new Option('Curves: LEGO radii', '0'));
// (every radius curves.scad makes, 24 + 8k studs, up to R1000: LEGO's and the common ones first, in a group of their own)
{
  const common: readonly number[] = COMMON_RADII, g1 = document.createElement('optgroup'), g2 = document.createElement('optgroup');
  g1.label = 'LEGO and common radii'; g2.label = 'Every radius to R1000';
  for (const r of common) g1.append(new Option(`Curves: R${r}`, String(r)));
  for (let r = 24; r <= 1000; r += 8) if (!common.includes(r)) g2.append(new Option(`Curves: R${r}`, String(r)));
  radiusSel.append(g1, g2);
}
// (remembered: it's how you like to draw, not part of the design)
try { const v = localStorage.getItem('btd-radius'); if (v && [...radiusSel.options].some((op) => op.value === v)) radiusSel.value = v; } catch { /* fine */ }
radiusSel.addEventListener('change', () => { try { localStorage.setItem('btd-radius', radiusSel.value); } catch { /* fine */ } });
// What Draw lays: train track or monorail (beside the curves picker; remembered, as the curves are)
const systemSel = document.createElement('select');
systemSel.id = 'system'; systemSel.title = 'What Draw lays: train track or LEGO monorail. A branch drawn off a track is the same as that track.';
systemSel.append(new Option('Track: train', 'train'), new Option('Track: monorail', 'monorail'));
try { const v = localStorage.getItem('btd-system'); if (v === 'monorail') systemSel.value = v; } catch { /* fine */ }
systemSel.addEventListener('change', () => { try { localStorage.setItem('btd-system', systemSel.value); } catch { /* fine */ } });
radiusSel.after(systemSel);
let touchbarReady = false;
const canvas = new TrackCanvas($<HTMLCanvasElement>('track'), {
  design: () => design,
  changed: (commit) => changed(commit, commit), // (one undo step per finished action, none for each mouse move)
  revert: () => restore(history.current), // (Esc mid-drag: back to the last finished action)
  item: () => { const si = canvas.selItem; if (si?.kind === 'stretch' && !openParts.has('Bed and underside')) { openParts.add('Bed and underside'); keepParts(); render(); } updateSelbar(); drawItemCard(); if (twReady && (si?.kind === 'joint' || twJointShown)) renderTrackwork(twList); },
  live: (route) => (route === undefined ? render() : renderCard(route)), // (a handle being dragged: the route's card shows its numbers as they change)
  select: () => { foldedCards.clear(); render(); updateSelbar(); },
  radius: () => Number(radiusSel.value),
  system: () => (systemSel.value === 'monorail' ? 'monorail' : 'train'),
  leaveDraw: () => setMode('select'),
  throwPoints: (key) => { throwPoints(key); },
  split: (i, s) => splitRouteAt(i, s),
  cut: (i, s) => cutRouteAt(i, s),
  enterDraw: () => setMode('draw'),
  place: (tpl, pl) => {
    const res = addTemplate(design, tpl, pl);
    if (placingPart) {
      // (a part: its track selected to lay the next part on, turned round first if its end is the one that joined and its start is free)
      placingPart = false;
      const i = res.routes[0], name = design.routes[i].name;
      const open = openEnds(design.routes).filter((e) => e.route === name);
      if (!open.some((e) => e.end === 'end') && open.some((e) => e.end === 'start') && res.routes.length === 1) design.routes[i] = { ...reversedRoute(design.routes[i]), name };
      canvas.setSelection([i]); openCards.clear(); changed(true);
      canvas.say(`Laid ${name}: the next part goes on its end`, 3500);
      return;
    }
    canvas.setSelection(res.routes, res.tables); openCards.clear(); changed(true);
    const labels = (k: string) => OPTION_FORM.flatMap((s) => s.fields).find((f) => f.key === k)?.label ?? k;
    canvas.say(res.differing.length ? `Added with this design's settings; the template alone uses: ${res.differing.map(labels).join(', ')}` : `Added ${res.routes.length} route${res.routes.length === 1 ? '' : 's'}`, res.differing.length ? 10000 : 3500);
  },
  status: (hint, at) => {
    if (hintEl.textContent !== hint) { hintEl.textContent = hint; $('plan').style.setProperty('--hint-h', `${hintEl.offsetHeight}px`); }
    coordsEl.textContent = at ? `x ${at[0]}, y ${at[1]} studs` : '';
    // (not from the first draw, inside the constructor: the bar's made further down)
    if (touchbarReady) renderTouchbar();
  },
});
// The touch bar: on a touch screen, buttons for what keys do while placing a part, drawing, drawing a cut path or using a tool.
const touchbarEl = $('touchbar');
let touchbarSig = '';
function renderTouchbar() {
  const tools = canvas.touchTools(), sig = JSON.stringify(tools);
  if (sig === touchbarSig) return;
  touchbarSig = sig;
  // (in groups that wrap as a whole: turn and mirror, the four arrows, the rest)
  const groups = new Map<number, HTMLElement>();
  for (const t of tools) {
    const b = document.createElement('button'); b.type = 'button'; b.dataset.act = t.id; b.textContent = t.label; b.title = t.title; b.setAttribute('aria-label', t.title);
    if (t.on !== undefined) b.setAttribute('aria-pressed', String(t.on));
    if (t.primary) b.className = 'primary';
    b.disabled = !!t.off;
    const k = t.group ?? 0;
    if (!groups.has(k)) { const g = document.createElement('div'); g.className = 'tbgroup'; groups.set(k, g); }
    groups.get(k)!.append(b);
  }
  touchbarEl.replaceChildren(...[...groups.entries()].sort((a, b) => (a[0] || 99) - (b[0] || 99)).map((e) => e[1]));
  touchbarEl.hidden = !tools.length;
}
touchbarReady = true;
touchTips();
// (the legend's line for a finger: there's no hover)
if (finger()) $('legend-hint').textContent = 'Tap a row to hide it; the line at the foot says what a tap does.';
touchbarEl.addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-act]'); if (b && !b.disabled) canvas.touchDo(b.dataset.act!); });
// Plan layers on and off: click one in the legend (remembered).
// (the anti-stud tubes off to start with: a ring at every one cluttered the plan)
canvas.hidden.add('grips');
try { const v = localStorage.getItem('btd-hidden'); if (v) { canvas.hidden.clear(); for (const k of JSON.parse(v) as string[]) canvas.hidden.add(k); } } catch { /* fine */ }
document.querySelectorAll<HTMLElement>('#legend [data-layer]').forEach((el) => {
  const k = el.dataset.layer!;
  el.title = 'Click to show or hide this on the plan';
  // (by the keyboard too: Tab to it, Enter or Space)
  el.tabIndex = 0; el.setAttribute('role', 'button');
  el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); el.click(); } });
  el.classList.toggle('off', canvas.hidden.has(k));
  el.addEventListener('click', () => {
    if (canvas.hidden.has(k)) canvas.hidden.delete(k); else canvas.hidden.add(k);
    el.classList.toggle('off', canvas.hidden.has(k));
    try { localStorage.setItem('btd-hidden', JSON.stringify([...canvas.hidden])); } catch { /* fine */ }
    canvas.draw();
  });
});
// (the legend folded away, remembered)
const legendEl = $('legend');
const foldLegend = (on: boolean) => { legendEl.classList.toggle('folded', on); $('legend-fold').classList.toggle('on', !on); $('legend-fold').setAttribute('aria-expanded', String(!on)); try { localStorage.setItem('btd-legend', on ? '0' : '1'); } catch { /* fine */ } };
// (shut to start with: open, it covers the plan)
{ let open = false; try { open = localStorage.getItem('btd-legend') === '1' && !finger(); } catch { /* fine */ } foldLegend(!open); }
$('legend-fold').addEventListener('click', () => foldLegend(!legendEl.classList.contains('folded')));
// The Pick list (in the legend, with the expert tools shown): what a click on the plan takes; remembered.
{
  const pick = $<HTMLSelectElement>('pick');
  for (const p of PICKS) { const o = new Option(p.label, p.id); o.title = p.tip; pick.append(o); }
  try { const v = localStorage.getItem('btd-pick'); if (isPick(v)) canvas.pick = v; } catch { /* fine */ }
  pick.value = canvas.pick;
  // (the chips over the plan: the same choice, a tap each; a tap also goes to Select, where the choice counts)
  const chips = $('layers');
  // (the chips stop short of the legend, beside them at the top right: its width kept as a CSS variable)
  new ResizeObserver(() => { $('plan').style.setProperty('--legend-w', `${legendEl.offsetWidth}px`); }).observe(legendEl);
  for (const p of PICKS) {
    const b = document.createElement('button'); b.type = 'button'; b.dataset.pick = p.id; b.textContent = PICK_CHIPS[p.id]; b.title = p.tip;
    b.addEventListener('click', () => { if (canvas.mode !== 'select') $('mode-select').click(); setPick(p.id); });
    chips.append(b);
  }
  // (stage 4: + Rail and + Sleeper beside them: the next press on the plan lays one)
  for (const [k, label, pickTo] of [['rail', '+ Rail', 'rail'], ['sleeper', '+ Sleeper', 'sleeper']] as const) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'add'; b.dataset.add = k; b.textContent = label;
    b.title = k === 'rail' ? 'Lay a rail by hand: press where it starts and drag to where it ends (a tap lays one 8 studs long). On a track it joins its part; off every track it prints on its own.' : 'Lay a sleeper by hand: tap where it goes (across the track there, if it\'s on one). On a track it joins its part; off every track it prints on its own.';
    b.addEventListener('click', () => { if (canvas.mode !== 'select') $('mode-select').click(); setPick(pickTo); canvas.armFree(canvas.freeArmed === k ? undefined : k); });
    chips.append(b);
  }
  // (stage 6: + Joint and + Label: the next tap on a track adds one there)
  for (const [k, label, tip] of [['conn', '+ Joint', 'Add a joint: tap a track where its parts should join (an ordinary track end each side; the track\'s other joints kept where they are).'], ['label', '+ Label', 'Add a label: tap a track where it goes, under that part (a flat underside only).']] as const) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'add'; b.dataset.add = k; b.textContent = label; b.title = tip;
    b.addEventListener('click', () => { if (canvas.mode !== 'select') $('mode-select').click(); setPick(k); canvas.armAdd(canvas.addArmed === k ? undefined : k); });
    chips.append(b);
  }
  // (stage 7: + Studs off: the next tap on the plan adds a stud-off area there)
  {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'add'; b.dataset.add = 'studsoff'; b.textContent = '+ Studs off';
    b.title = 'Keep studs off an area: tap where, then drag it or its corners. Whole studs, so no stud is ever cut.';
    b.addEventListener('click', () => { if (canvas.mode !== 'select') $('mode-select').click(); setPick('studs'); canvas.armAdd(canvas.addArmed === 'studsoff' ? undefined : 'studsoff'); });
    chips.append(b);
  }
  const setPick = (v: PickId, legend = true) => {
    canvas.pick = v; pick.value = v;
    for (const b of chips.querySelectorAll<HTMLButtonElement>('button')) { const on = b.dataset.pick === v; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }
    try { localStorage.setItem('btd-pick', v); } catch { /* fine */ }
    canvas.draw(); if (legend) updateLegend();
  };
  setPick(canvas.pick, false);
  pick.addEventListener('change', () => {
    if (!isPick(pick.value)) return;
    setPick(pick.value);
    // (back to the plan: its keys work at once)
    pick.blur();
  });
}
// Loops open at (in the legend, with the expert tools shown): where a loop that can't stay closed opens when a track in
// it is reshaped (connections.ts LoopOpens); remembered in this browser, as the Pick list.
{
  const lo = $<HTMLSelectElement>('loop-opens');
  for (const [v, t, tip] of [['changed', 'the changed end (default)', 'The rest of the loop stays where it is; the joint at the end being changed opens, under the pointer.'],
    ['far', 'the far side', 'The rest of the loop swings round with the change, as joined track does elsewhere; the joint at the reshaped track\'s other end opens.']] as const) { const o = new Option(t, v); o.title = tip; lo.append(o); }
  try { const v = localStorage.getItem('btd-loop-opens'); if (v === 'changed' || v === 'far') canvas.loopOpens = v; } catch { /* fine */ }
  lo.value = canvas.loopOpens;
  lo.addEventListener('change', () => {
    if (lo.value !== 'changed' && lo.value !== 'far') return;
    canvas.loopOpens = lo.value;
    try { localStorage.setItem('btd-loop-opens', lo.value); } catch { /* fine */ }
    lo.blur();
  });
}
// By hand only (a button at the top of the legend, with the expert tools shown): tracks with nothing by hand drawn faint;
// remembered in this browser, as the Pick list.
{
  const dim = $<HTMLButtonElement>('dim-plain');
  try { canvas.dimPlain = localStorage.getItem('btd-dim-plain') === '1'; } catch { /* fine */ }
  const show = () => { dim.classList.toggle('on', canvas.dimPlain); dim.setAttribute('aria-pressed', String(canvas.dimPlain)); };
  show();
  dim.addEventListener('click', () => {
    canvas.dimPlain = !canvas.dimPlain;
    try { localStorage.setItem('btd-dim-plain', canvas.dimPlain ? '1' : '0'); } catch { /* fine */ }
    show(); dim.blur(); canvas.draw();
  });
}
canvas.expert = expertTools; syncExpert();
$('expert-toggle').addEventListener('click', () => setExpert(!expertTools));
canvas.draw();
(window as unknown as { btdCanvas: unknown }).btdCanvas = canvas; // (for the browser checks)
const setMode = (m: 'draw' | 'select' | 'measure') => {
  canvas.mode = m; canvas.stopDrawing();
  $('mode-draw').classList.toggle('on', m === 'draw'); $('mode-select').classList.toggle('on', m === 'select'); $('mode-measure').classList.toggle('on', m === 'measure');
  $('drawbar').hidden = m !== 'draw';
};
$('mode-draw').addEventListener('click', () => setMode('draw'));
$('mode-select').addEventListener('click', () => setMode('select'));
$('mode-measure').addEventListener('click', () => setMode('measure'));
$('fit').addEventListener('click', () => canvas.fit());
// Show or hide the 3D preview (remembered in the browser).
const mainEl = document.querySelector('main')!;
type ViewMode = 'plan' | 'both' | '3d';
let viewMode: ViewMode = show3d ? 'both' : 'plan';
try { if (show3d && localStorage.getItem('btd-3d') === '3d') viewMode = '3d'; } catch { /* fine */ }
const set3d = (m: ViewMode) => {
  viewMode = m; show3d = m !== 'plan';
  mainEl.classList.toggle('no3d', !show3d); mainEl.classList.toggle('only3d', m === '3d');
  // (the status line, with the build's progress, goes with the plan while the 3D view is hidden)
  (show3d ? $('view3d') : $('plan')).append($('buildstatus'), $('status'));
  for (const [id, v] of [['view-plan', 'plan'], ['view-both', 'both'], ['view-3d', '3d']] as const) { $(id).classList.toggle('on', v === m); $(id).setAttribute('aria-pressed', String(v === m)); }
  try { localStorage.setItem('btd-3d', m === 'plan' ? '0' : m === '3d' ? '3d' : '1'); } catch { /* fine */ }
};
set3d(viewMode);
const showView = (m: ViewMode) => {
  if (m === viewMode) return;
  const was = show3d; set3d(m);
  if (was === show3d) return;
  dropBuild();
  // (shown again, out of date: built now, if Auto's on; else it says to press Build)
  if (show3d && stale) { if (autoBuild) { stale = false; requestBuild(true); } else { $('rebuild').textContent = 'Build'; setStatus('The 3D view is built when you press Build (Build as I draw is off).', '', true); } }
};
const toggle3d = () => showView(show3d ? 'plan' : 'both');
$('view-plan').addEventListener('click', () => showView('plan')); $('view-both').addEventListener('click', () => showView('both')); $('view-3d').addEventListener('click', () => showView('3d'));
// (a step of the history is a design as any other: checked as it's taken, and whatever was being dragged on the plan let go of, not carried on with on a design it wasn't begun on)
const restore = (json: string) => { try { design = readDesign(JSON.parse(json)); } catch { return; } replaced(); save(); render(); canvas.draw(); updateHistoryButtons(); showSaveName(); requestBuild(); };
const undo = () => { const j = history.undo(); if (j !== undefined) restore(j); };
const redo = () => { const j = history.redo(); if (j !== undefined) restore(j); };
function updateHistoryButtons() {
  ($('undo') as HTMLButtonElement).disabled = !history.canUndo;
  ($('redo') as HTMLButtonElement).disabled = !history.canRedo;
}
$('undo').addEventListener('click', undo);
$('redo').addEventListener('click', redo);
addEventListener('keydown', (e) => {
  if (canvas.isPlacing) return; // (a template being placed takes R, M and Esc itself)
  // (a dialog open over the page: Esc closes Help (? too), and no other key is a shortcut: nothing's changed behind it)
  const dialog = dialogOpen(), helpOpen = helpEl.open;
  if (e.key === '?' && helpOpen && !typingIn(e)) { helpEl.close(); return; }
  // (the design's file, not the browser's Save page and Open file; while typing in a field too: what's typed is taken first)
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && !dialog) { e.preventDefault(); if (typingIn(e)) (e.target as HTMLElement).blur(); saveFile(e.shiftKey); return; }
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'o' && !dialog) { e.preventDefault(); $('load').click(); return; }
  // (undo and redo work from a drop-down or a number whose change is taken: only a number or text mid-typing keeps its own undo)
  const tgt = e.target as HTMLElement | null, undoKey = (e.ctrlKey || e.metaKey) && ['z', 'y'].includes(e.key.toLowerCase()) && !dialog;
  if (undoKey && typingIn(e) && (tgt?.tagName === 'SELECT' || (tgt instanceof HTMLInputElement && tgt !== typing))) { e.preventDefault(); tgt.blur(); (e.key.toLowerCase() === 'y' || e.shiftKey ? redo : undo)(); return; }
  if (typingIn(e) || dialog) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); (e.shiftKey ? redo : undo)(); }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'd' || e.key === 'D') setMode('draw');
  if (e.key === 's' || e.key === 'S') { if (canvas.mode === 'select' && canvas.selection().length === 1) canvas.splitHere(); else setMode('select'); }
  if (e.key === 't' || e.key === 'T') setMode(canvas.mode === 'measure' ? 'select' : 'measure');
  if (e.key === 'p' || e.key === 'P') toggle3d();
  if ((e.key === 'f' || e.key === 'F') && !e.ctrlKey && !e.metaKey) canvas.fit(true);
  if (e.key === '?') openDialog(helpEl, $('help-close'));
  if (e.key === ',') setSide(isSet(side) ? undefined : lastSet);
});

// The panel down the right: the tracks, a tab of the settings, or (from the tools) the pieces or the tables; or shut. Remembered, but on a phone, where it covers the view.
const settingsEl = $('settings');
const narrow = () => matchMedia('(max-width: 760px)').matches;
const isSet = (s: Side) => TABS.some((x) => x.id === s);
function sideTitle() {
  const n = design.routes.length;
  $('routes-title').textContent = side === 'pieces' ? 'Pieces' : side === 'tables' ? 'Tables' : n ? `Tracks (${n})` : 'Tracks';
}
function setSide(s: Side, draw = true) {
  side = s; if (s) document.body.dataset.side = s; else delete document.body.dataset.side;
  if (isSet(s)) lastSet = s!;
  settingsEl.hidden = !isSet(s);
  for (const b of $('tabs').querySelectorAll('button')) { const on = b.id === `tab-${s}`; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); }
  for (const [id, on] of [['tool-pieces', s === 'pieces'], ['tool-tables', s === 'tables'], ['toggle-panel', s === 'tracks'], ['settings-open', isSet(s)]] as const) { $(id).classList.toggle('on', on); $(id).setAttribute('aria-expanded', String(on)); }
  sideTitle();
  try { localStorage.setItem('btd-side', s ?? ''); } catch { /* fine */ }
  if (isSet(s) && draw) { onlyChanged = false; if (optQuery) { optQuery = ''; $<HTMLInputElement>('settings-search').value = ''; } $('options').scrollTop = 0; renderOptions(); }
}
/** A tab or a tool's panel pressed: opened, or shut if it's the one that's open. */
const pressSide = (s: string) => setSide(side === s && !(onlyChanged && isSet(s)) ? undefined : s);
{
  const tab = (id: string, title: string, icon: string, tip: string) => {
    const b = document.createElement('button'); b.type = 'button'; b.id = `tab-${id}`; b.title = tip; b.setAttribute('role', 'tab');
    b.innerHTML = `<svg><use href="#${icon}"/></svg><span></span>`; b.querySelector('span')!.textContent = title;
    b.addEventListener('click', () => pressSide(id)); return b;
  };
  $('tabs').append(tab('tracks', 'Tracks', 'i-list', 'Your tracks, each with its shape, ends and height'), document.createElement('hr'), ...TABS.map((x) => tab(x.id, x.title, x.icon, x.tip)));
  // (up and down move between the tabs)
  $('tabs').addEventListener('keydown', (e) => {
    const d = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0; if (!d) return;
    const bs = [...$('tabs').querySelectorAll('button')], i = bs.indexOf(document.activeElement as HTMLButtonElement);
    e.preventDefault(); bs[(i + d + bs.length) % bs.length].focus();
  });
}
let sideAt = 'tracks';
try { const v = localStorage.getItem('btd-side'); if (v !== null) sideAt = v; } catch { /* fine */ }
$('tool-pieces').addEventListener('click', () => pressSide('pieces')); $('tool-tables').addEventListener('click', () => pressSide('tables'));
$('toggle-panel').addEventListener('click', () => pressSide('tracks'));
$('settings-open').addEventListener('click', () => setSide(isSet(side) ? undefined : lastSet));
for (const b of document.querySelectorAll('.side-close')) b.addEventListener('click', () => setSide(undefined));
{
  const search = $<HTMLInputElement>('settings-search');
  search.addEventListener('input', () => { optQuery = search.value.trim(); renderOptions(); });
  $('settings-changed').addEventListener('click', () => { onlyChanged = !onlyChanged; $('options').scrollTop = 0; renderOptions(); });
  search.addEventListener('keydown', (e) => { if (e.key === 'Escape' && search.value) { e.stopPropagation(); search.value = ''; optQuery = ''; renderOptions(); } });
}

// (a phone: a tap on the plan shuts the panel over it)
$('track').addEventListener('touchstart', () => { if (narrow() && side) setSide(undefined); }, { passive: true });

// ---------- reporting a problem, and the designs built lately ----------
/** What the page knows, for a report (report.ts says what goes in it). */
function reportInput(now = new Date()): ReportInput {
  const size = (p: Piece): [number, number, number] | undefined => {
    const a = p.positions; if (!a.length) return undefined;
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let k = 0; k < a.length; k += 3) for (let j = 0; j < 3; j++) { lo[j] = Math.min(lo[j], a[k + j]); hi[j] = Math.max(hi[j], a[k + j]); }
    return [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]];
  };
  const v = (x: THREE.Vector3): [number, number, number] => [x.x, x.y, x.z];
  return {
    version: APP_VERSION, now, userAgent: navigator.userAgent, window: { width: innerWidth, height: innerHeight, pixelRatio: devicePixelRatio },
    design, status: { info: infoEl.textContent ?? '', problem: errEl.textContent ?? '' }, warnings: lastBuild.warnings, issues: lastBuild.issues, buildMs: lastBuild.ms,
    pieces: pieces.map((p) => ({ name: p.name, lego: !!p.lego, size: size(p) })),
    toggles: { auto: autoBuild, show3d, shown: [...shown], explode: Number(explodeEl.value), mode: canvas.mode },
    selection: canvas.selection(), plan: canvas.view(), camera: { position: v(camera.position), target: v(controls.target), up: v(camera.up) },
  };
}
/** The two views as they are on screen (the 3D one drawn just now, so nothing has to be kept: no cost to the view). */
function viewPngs() {
  let plan: Uint8Array | undefined, view3d: Uint8Array | undefined;
  try { canvas.draw(); plan = pngBytes($<HTMLCanvasElement>('track').toDataURL('image/png')); } catch { /* fine: a report without it */ }
  try { renderer.render(scene, camera); view3d = pngBytes(renderer.domElement.toDataURL('image/png')); } catch { /* fine */ }
  return { plan, view3d };
}
function reportProblem() {
  const note = prompt('What looks wrong? (You can leave this empty.) A zip with the design, the settings, the build\'s words and two pictures is then downloaded.', '');
  if (note === null) return;
  const now = new Date();
  const z = reportZip(reportInput(now), note, viewPngs());
  download(new Blob([z as BlobPart], { type: 'application/zip' }), reportName(design.name, now));
}
$('report-open').addEventListener('click', reportProblem);
$('report-help').addEventListener('click', reportProblem);

/** Show the view a report was made in: the 3D camera, which kinds were shown, Explode, and the plan's zoom. */
function applyView(r: Report) {
  const vw = r.views;
  try {
    if (Array.isArray(r.toggles?.shown)) {
      shown.clear(); for (const k of r.toggles.shown) shown.add(k);
      document.querySelectorAll<HTMLButtonElement>('button.show').forEach((b) => b.classList.toggle('on', shown.has(b.dataset.show!)));
      showPieces(pieces);
    }
    if (typeof r.toggles?.explode === 'number') { explodeEl.value = String(r.toggles.explode); applyExplode(); }
    const c = vw?.view3d;
    if (c) { camera.position.set(...c.position); controls.target.set(...c.target); camera.up.set(...c.up); camera.lookAt(controls.target); controls.update(); framed = true; redraw3d(); }
    if (vw?.plan) canvas.setView(vw.plan);
  } catch { /* a view that can't be shown: the design is what matters */ }
}

const BUILT = 'btd-built';
/** This design, built: kept among the last 20 built (their time and status line), in this browser. */
function rememberBuilt() {
  if (!design.routes.length) return;
  try {
    const list = pushBuilt(readBuilt(localStorage.getItem(BUILT)), { json: JSON.stringify(design), at: Date.now(), status: infoEl.textContent ?? '', ...(design.name && { name: design.name }) });
    localStorage.setItem(BUILT, JSON.stringify(list));
  } catch { /* storage full or off: fine */ }
}
// The printer's fits, found from a print (calibrateui.ts): set in this design, and kept for new ones.
const calibrate = calibrateDialog($<HTMLDialogElement>('calib-dlg'), {
  options: () => design.options ?? {},
  apply: (f) => { design.options = { ...design.options, ...f }; changed(true); renderOptions(); },
  save: (d) => download(new Blob([d.data as BlobPart], { type: d.type }), d.name),
  spawn: () => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }) as unknown as WorkerPort,
});
$('calib-open').addEventListener('click', () => calibrate.open());
const recentDlg = $<HTMLDialogElement>('recent-dlg');
function showRecent() {
  const body = $('recent-body'); body.replaceChildren();
  let list: BuiltEntry[] = [];
  try { list = readBuilt(localStorage.getItem(BUILT)); } catch { /* fine */ }
  if (!list.length) { const p = document.createElement('p'); p.textContent = 'No design has been built in this browser yet. Each one that builds is kept here (the last 20).'; body.append(p); }
  for (const e of list) {
    const row = document.createElement('div'); row.className = 'rrow';
    const when = new Date(e.at), what = document.createElement('div');
    const b = document.createElement('b'); b.textContent = e.name || 'Untitled';
    const t = document.createElement('span'); t.textContent = ` ${when.toLocaleDateString()} ${when.toLocaleTimeString()}`;
    const st = document.createElement('div'); st.className = 'rstatus'; st.textContent = e.status || 'No status line';
    what.append(b, t, st);
    row.append(what, btn('Open', () => { /* below */ }, ''), btn('Download', () => { /* below */ }, ''));
    const [open, dl] = [...row.querySelectorAll('button')];
    open.addEventListener('click', async () => {
      try {
        const d = readDesign(JSON.parse(e.json));
        if (!(await mayReplace())) return;
        design = d; replaced(); framed = false; changed(true); markClean(); canvas.fit(); recentDlg.close();
      } catch (err) { setStatus('', `Couldn't open it: ${err instanceof Error ? err.message : err}`); }
    });
    dl.addEventListener('click', () => download(new Blob([JSON.stringify(JSON.parse(e.json), null, 2)], { type: 'application/json' }), `${fileBaseOf(e.name)}.btd.json`));
    body.append(row);
  }
}
$('recent-open').addEventListener('click', () => { showRecent(); recentDlg.showModal(); });
$('recent-close').addEventListener('click', () => recentDlg.close());
recentDlg.addEventListener('click', (e) => { if (e.target === recentDlg) recentDlg.close(); });

// Installable (add to home screen): the service worker keeps the app (and the geometry kernel) for offline use.
if ('serviceWorker' in navigator && import.meta.env.PROD) addEventListener('load', () => {
  navigator.serviceWorker.register('sw.js').catch(() => { /* (no offline copy: fine) */ });
  // (the first visit: the page and its scripts were fetched before the service worker was there to keep them, so it's
  // told what they were, and the geometry kernel, not fetched till the first build: offline works after one visit, not two)
  void navigator.serviceWorker.ready.then((reg) => reg.active?.postMessage({ keep: [location.href, new URL(wasmUrl, location.href).href, ...performance.getEntriesByType('resource').map((e) => e.name)] })).catch(() => { /* fine */ });
});

// Help
// (Help and a setting's pictures are dialogs over the page: the keyboard's focus goes into them and stays there till
// they're closed (Esc, their button, or a click outside), then goes back to where it was)
const helpEl = $<HTMLDialogElement>('help'), choicesEl = $<HTMLDialogElement>('choices');
function openDialog(d: HTMLDialogElement, focus?: HTMLElement) {
  if (d.open) return;
  d.classList.add('open'); d.showModal();
  focus?.focus({ preventScroll: true });
}
const pictureEl = $<HTMLDialogElement>('picture');
for (const d of [helpEl, choicesEl, pictureEl]) {
  d.addEventListener('close', () => d.classList.remove('open'));
  d.addEventListener('click', (e) => { const r = d.getBoundingClientRect(); if (e.target === d && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) d.close(); });
}
$('about-open').addEventListener('click', () => { openDialog(helpEl, $('help-close')); helpEl.scrollTop = 0; });
$('help-close').addEventListener('click', () => helpEl.close());
// (over the whole page, the toolbar and panels dimmed under them too, not only the plan)
document.body.append(helpEl, choicesEl, pictureEl);
$('picture-close').addEventListener('click', () => pictureEl.close());
// (a tap on the picture: closer still, dragged about; again: all of it)
$('picture-img').addEventListener('click', (e) => {
  const box = $('picture-frame'), r = $('picture-img').getBoundingClientRect(), fx = (e.clientX - r.left) / r.width, fy = (e.clientY - r.top) / r.height;
  if (box.classList.toggle('close')) { box.scrollLeft = fx * box.scrollWidth - box.clientWidth / 2; box.scrollTop = fy * box.scrollHeight - box.clientHeight / 2; }
});
$('choices-close').addEventListener('click', () => choicesEl.close());

// The splitter between the plan and the 3D view (its share remembered).
const splitter = $('splitter');
const setSplit = (f: number) => {
  f = Math.min(0.85, Math.max(0.15, f));
  mainEl.style.setProperty('--plan', `${f}fr`); mainEl.style.setProperty('--view', `${1 - f}fr`);
  return f;
};
try { const f = Number(localStorage.getItem('btd-split')); if (f) setSplit(f); } catch { /* fine */ }
splitter.addEventListener('pointerdown', (e) => {
  splitter.setPointerCapture(e.pointerId); splitter.classList.add('dragging');
  const box = mainEl.getBoundingClientRect();
  const mv = (ev: PointerEvent) => {
    const f = setSplit((ev.clientY - box.top) / box.height);
    try { localStorage.setItem('btd-split', String(f)); } catch { /* fine */ }
  };
  // (a finger's drag can end in a cancel, not an up: either ends it)
  const end = () => { splitter.removeEventListener('pointermove', mv); splitter.removeEventListener('pointerup', end); splitter.removeEventListener('pointercancel', end); splitter.classList.remove('dragging'); };
  splitter.addEventListener('pointermove', mv);
  splitter.addEventListener('pointerup', end); splitter.addEventListener('pointercancel', end);
  e.preventDefault();
});
splitter.addEventListener('dblclick', () => { mainEl.style.removeProperty('--plan'); mainEl.style.removeProperty('--view'); try { localStorage.removeItem('btd-split'); } catch { /* fine */ } });
// (an empty plan: straight on to drawing)
$('clear').addEventListener('click', () => { if (!design.routes.length) return; design.routes = []; design = withFits(myFits(), design); canvas.setSelection([]); changed(true); renderOptions(); setMode('draw'); });
if (!design.routes.length) setMode('draw');

render();
changed();
showSaveName();

// Another tab or window on the same design: told when it writes the kept design, this one stops writing and asks which to keep.
addEventListener('storage', (e) => {
  if (e.key !== STORE || !tabs.changedElsewhere(e.newValue, JSON.stringify(design))) return;
  $('othertab').hidden = false;
});
$('othertab-load').addEventListener('click', () => {
  const j = tabs.choose('other'); $('othertab').hidden = true;
  try { if (j) { design = readDesign(JSON.parse(j)); replaced(); framed = false; changed(true); canvas.fit(); } } catch { save(); }
});
$('othertab-keep').addEventListener('click', () => { tabs.choose('mine'); $('othertab').hidden = true; save(); });


// ---------- selection: copy, cut, paste, duplicate, mirror, turn ----------
let clipboard: DRoute[] = [];
/** (the tables copied with them) */
let clipTables: Table[] = [];
// (and the trackwork's hand edits between them, by the names the routes had: they go with the copies)
let clipEdits: CopiedEdit[] = [], clipNames: string[] = [];
const selected = () => canvas.selection().filter((i) => i < design.routes.length);
const selectedTables = () => canvas.tableSelection();
const nextName = () => freeName(design, 'R');
const r3 = (v: number) => Math.round(v * 1000) / 1000;
/** Where a set of copies is held by (moved to the mouse): its first route's start, or with no route its first table's middle. */
const clipAnchor = (): [number, number] => clipboard.length ? [clipboard[0].x, clipboard[0].y] : clipTables.length ? (([x, y]) => [Math.round(x), Math.round(y)] as [number, number])(tableMiddle(clipTables[0])) : [0, 0];
/** Add routes and tables (copies), moved by (dx, dy) studs, and select them. */
function addRoutes(list: DRoute[], dx: number, dy: number, tables: Table[] = []) {
  const first = design.routes.length, names = new Map<string, string>();
  list.forEach((r, k) => { const name = nextName(); if (list === clipboard && clipNames[k] !== undefined) names.set(clipNames[k], name); design.routes.push({ ...structuredClone(r), name, x: r3(r.x + dx), y: r3(r.y + dy) }); });
  if (list === clipboard) pasteEdits(design, clipEdits, names, dx * 8, dy * 8);
  const t0 = design.tables?.length ?? 0;
  if (tables.length) design.tables = [...(design.tables ?? []), ...tables.map((t) => movedTable(structuredClone(t), dx, dy))];
  canvas.setSelection(list.map((_, k) => first + k), tables.map((_, k) => t0 + k));
  changed(true);
}
function copySel(cut = false, toBrowser = true) {
  // (nothing selected: what was copied stays copied)
  if (!selected().length && !selectedTables().length) return false;
  // (a copy isn't locked)
  clipboard = selected().map((i) => { const c = structuredClone(design.routes[i]); delete c.locked; return c; });
  clipTables = selectedTables().map((k) => { const c = structuredClone(design.tables![k]); delete c.locked; return c; });
  clipNames = selected().map((i) => design.routes[i].name || String(i));
  // (cut: the edits go with the routes, not left behind with nothing to be on)
  clipEdits = copyEdits(design, clipNames, cut);
  // (the browser may refuse to write to its own clipboard: not a problem, the copy is kept here; routes as before, the tables beside them)
  if (toBrowser) try { void navigator.clipboard?.writeText(JSON.stringify({ btdRoutes: clipboard, btdTables: clipTables })).catch(() => { /* fine */ }); } catch { /* fine */ }
  return true;
}
/** A copy of the selection beside it, the clipboard left as it was. */
function duplicateSel() {
  const keep = [clipboard, clipTables, clipNames, clipEdits] as const;
  if (!copySel(false, false)) return;
  addRoutes(clipboard, 8, 0, clipTables);
  [clipboard, clipTables, clipNames, clipEdits] = keep as [DRoute[], Table[], string[], CopiedEdit[]];
}
/** The selection can't be changed if any of it is locked: said in the hint line. True when refused. */
function refuseLocked(): boolean {
  const why = lockedWhy(design, selected(), selectedTables());
  if (why) canvas.say(why);
  return !!why;
}
function deleteSel() {
  if (refuseLocked()) return;
  for (const i of selected().sort((a, b) => b - a)) design.routes.splice(i, 1);
  const gone = new Set(selectedTables());
  if (gone.size && design.tables) { design.tables = design.tables.filter((_, k) => !gone.has(k)); if (!design.tables.length) delete design.tables; }
  canvas.stopDrawing(); canvas.setSelection([]); openCards.clear(); changed(true);
}
/** The last paste: of which clipboard, where the mouse was, and how many have gone there (pasted again to the same spot, each a step over, not on top). */
let lastPaste: { clip: DRoute[]; x: number; y: number; n: number } | undefined;
function pasteClip() {
  if (!clipboard.length && !clipTables.length) return;
  const m = canvas.mouseStuds(), p0 = clipAnchor();
  // at the mouse (the first route's start there), or a little over
  const x = m ? m[0] : p0[0] + 8, y = m ? m[1] : p0[1] + 8;
  const n = lastPaste?.clip === clipboard && lastPaste.x === x && lastPaste.y === y ? lastPaste.n + 1 : 0;
  lastPaste = { clip: clipboard, x, y, n };
  addRoutes(clipboard, x + 8 * n - p0[0], y + 8 * n - p0[1], clipTables);
}
/** Transform the selection (its tables too) about its first route's start (or, with no route, its first table's middle). */
function transformSel(f: (r: DRoute, px: number, py: number) => void, g: (t: Table, px: number, py: number) => Table, first?: (all: number[]) => void) {
  const sel = selected(), tk = selectedTables(); if (!sel.length && !tk.length) return;
  if (refuseLocked()) return;
  // (the tracks joined to the selected ones go along, as when they're dragged: connections.ts)
  const all = canvas.withJoined(sel), held = lockedWhy(design, all);
  if (held) { canvas.say(`${held}, and joined to this: take the joint apart first (click it, then Take apart)`); return; }
  first?.(all);
  const [px, py] = sel.length ? [design.routes[sel[0]].x, design.routes[sel[0]].y] : (([x, y]) => [Math.round(x), Math.round(y)])(tableMiddle(design.tables![tk[0]]));
  for (const i of all) f(design.routes[i], px, py);
  for (const k of tk) design.tables![k] = g(design.tables![k], px, py);
  changed(true);
}
const mirrorSel = () => transformSel((r, px) => mirrorRoute(r, px), (t, px) => mirroredTable(t, px), (all) => mirrorAnchors(design, all.map((i) => design.routes[i].name || String(i))));
const turnSel = (a: number) => transformSel((r, px, py) => {
  const c = Math.cos((a * Math.PI) / 180), sn = Math.sin((a * Math.PI) / 180), dx = r.x - px, dy = r.y - py;
  r.x = r3(px + dx * c - dy * sn); r.y = r3(py + dx * sn + dy * c);
  r.heading = r3((((r.heading + a + 180) % 360) + 360) % 360 - 180);
}, (t, px, py) => turnedTable(t, px, py, a));
/** Route i cut into parts by hand at s studs along it (its card's Add a cut): still one route. Undefined when done, else why not. */
function cutRouteAt(i: number, s: number): string | undefined {
  const r = design.routes[i], why = r ? addCut(r, s) : 'no such route';
  if (why) return why;
  openParts.add('Cuts into parts'); keepParts(); changed(true);
  canvas.say(`${r.name || 'The track'} is cut into parts at ${s} studs: an ordinary track end each side`);
  return undefined;
}
/** Route i cut in two at s studs along it (Split): both halves selected. Undefined when done, else why not. */
function splitRouteAt(i: number, s: number): string | undefined {
  { const why = lockedWhy(design, [i]); if (why) return why; }
  const res = splitRoute(design, i, s);
  if ('problem' in res) return res.problem;
  canvas.setSelection([i, i + 1]); openCards.clear(); changed(true);
  canvas.say(`Split into ${res.first} and ${res.second}`);
  return undefined;
}
/** Parallel…: a form on the plan for the side and spacing; Make track adds the route. */
const parForm = $('selform'), parSide = $<HTMLSelectElement>('par-side'), parSpacing = $<HTMLInputElement>('par-spacing'), parWhy = $('par-why');
parSpacing.value = String(LIMITS.spacing[2]); parSpacing.min = String(LIMITS.spacing[0]); parSpacing.max = String(LIMITS.spacing[1]);
$('par-range').textContent = `${rangeText(LIMITS.spacing)} 8 and 16 are the usual.`;
const closeParallel = () => { parForm.hidden = true; parWhy.textContent = ''; };
function makeParallel() {
  const sel = selected();
  if (sel.length !== 1) { parWhy.textContent = 'Select one route first.'; return; }
  const res = parallelRoute(design, design.routes[sel[0]], parSide.value === 'right' ? 'right' : 'left', Number(parSpacing.value));
  if ('problem' in res) { parWhy.textContent = `Can't: ${res.problem}.`; return; }
  design.routes.push(res.route);
  canvas.setSelection([design.routes.length - 1]); openCards.clear(); closeParallel(); changed(true);
  canvas.say(`${res.route.name} made, ${parSpacing.value} studs to the ${parSide.value} of ${design.routes[sel[0]].name || sel[0]}`);
}
$('sel-parallel').addEventListener('click', () => { parForm.hidden = !parForm.hidden; parWhy.textContent = ''; if (!parForm.hidden) parSpacing.focus(); });
$('par-make').addEventListener('click', makeParallel);
$('par-cancel').addEventListener('click', closeParallel);
parSpacing.addEventListener('keydown', (e) => { if (e.key === 'Enter') makeParallel(); else if (e.key === 'Escape') closeParallel(); });
/** Two selected routes that meet made one (Merge). */
function mergeSel() {
  const [i, j] = selected();
  if (refuseLocked()) return;
  const res = mergeRoutes(design, i, j);
  if ('problem' in res) { canvas.say(`Can't merge: ${res.problem}`); return; }
  canvas.setSelection([res.index]); openCards.clear(); changed(true);
}
function updateSelbar() {
  const n = selected().length + selectedTables().length, bar = $('selbar');
  // (a cut, a cut path or a stretch selected, or a joint alone: the bar is that item's: what it is, and what can be done with it)
  const several = canvas.selItems().filter(boxable);
  const it = canvas.selItem, label = several.length > 1 ? itemsLabel(several) : it && itemLabel(design, it, canvas.jointList()), itemMode = !!it && !!label && (it.kind !== 'joint' || n === 0);
  bar.classList.toggle('item', itemMode);
  $('sel-item-del').hidden = !itemMode || it.kind === 'joint';
  for (const id of ['sel-item-left', 'sel-item-up', 'sel-item-down', 'sel-item-right']) $(id).hidden = !itemMode || it.kind === 'joint' || it.kind === 'tw';
  if (itemMode && it.kind === 'tw') $('sel-item-del').hidden = (it.tw !== 'points' && it.tw !== 'check') || it.blade !== undefined;
  // (stage 6: a track's own end can't be deleted, nor moved on its own: it goes with its track)
  if (itemMode && it.kind === 'conn' && it.end) for (const id of ['sel-item-del', 'sel-item-left', 'sel-item-up', 'sel-item-down', 'sel-item-right']) $(id).hidden = true;
  // (stage 7: the app's stud-off area stays where its points are: nothing to move or delete)
  if (itemMode && it.kind === 'studsoff' && !it.id) for (const id of ['sel-item-del', 'sel-item-left', 'sel-item-up', 'sel-item-down', 'sel-item-right']) $(id).hidden = true;
  $('sel-item-done').hidden = !itemMode;
  bar.hidden = !itemMode && n === 0 && !clipboard.length && !clipTables.length;
  $('sel-count').textContent = itemMode ? label! : n ? `${n} selected` : 'clipboard:';
  if (itemMode) closeParallel();
  for (const id of ['sel-copy', 'sel-cut', 'sel-dup', 'sel-mirror', 'sel-rotl', 'sel-rotr', 'sel-del']) ($(id) as HTMLButtonElement).disabled = n === 0;
  ($('sel-paste') as HTMLButtonElement).disabled = !clipboard.length && !clipTables.length;
  const sel = selected(), one = sel.length === 1 && !selectedTables().length, two = sel.length === 2 && !selectedTables().length;
  const split = $('sel-split') as HTMLButtonElement, merge = $('sel-merge') as HTMLButtonElement, mp = two ? mergeProblem(design, sel[0], sel[1]) : undefined;
  ($('sel-savetpl') as HTMLButtonElement).disabled = n === 0;
  ($('sel-parallel') as HTMLButtonElement).disabled = !one; if (!one) closeParallel();
  split.disabled = !one; merge.disabled = !two || !!mp;
  split.title = one ? 'Cut the selected route in two where you click on it, a whole stud along (S with the pointer on it)' : 'Split: select one route first';
  // (a joint selected on the plan: Take apart, or Join again)
  const sj = canvas.jointSelected(), apart = $('sel-apart') as HTMLButtonElement, join = $('sel-join') as HTMLButtonElement;
  apart.hidden = !sj?.joined; join.hidden = !sj?.apart;
  if (sj) { apart.title = `Take ${sj.names} apart here: they still touch, but each moves and is reshaped on its own`; join.title = `Join ${sj.names} again: they move together`; }
  merge.title = two ? (mp ? `Merge: can't, ${mp}` : 'Make these two routes one track') : 'Merge: select two routes that meet end to end';
}
$('sel-copy').addEventListener('click', () => { copySel(); updateSelbar(); });
$('sel-cut').addEventListener('click', () => { if (!refuseLocked() && copySel(true)) deleteSel(); updateSelbar(); });
$('sel-paste').addEventListener('click', () => { pasteClip(); updateSelbar(); });
$('sel-dup').addEventListener('click', () => { duplicateSel(); updateSelbar(); });
$('sel-mirror').addEventListener('click', mirrorSel);
$('sel-split').addEventListener('click', () => canvas.splitHere(true));
$('sel-savetpl').addEventListener('click', () => {
  const sel = selected(), tk = selectedTables();
  const why = saveAsTemplate(designOfSelection(design, sel, tk), (sel.length ? design.routes[sel[0]].name : '') || design.name || 'My template');
  if (why) canvas.say(`Not saved: ${why}`);
});
$('sel-merge').addEventListener('click', mergeSel);
$('sel-apart').addEventListener('click', () => canvas.takeApart(true));
$('sel-join').addEventListener('click', () => canvas.takeApart(false));
$('sel-item-del').addEventListener('click', () => canvas.deleteItem());
// (the arrows and Done: what the arrow keys and Esc do, for a finger or a mouse)
for (const [id, key] of [['sel-item-left', 'ArrowLeft'], ['sel-item-up', 'ArrowUp'], ['sel-item-down', 'ArrowDown'], ['sel-item-right', 'ArrowRight'], ['sel-item-done', 'Escape']] as const) $(id).addEventListener('click', () => canvas.touchDo(key));
$('sel-rotl').addEventListener('click', () => turnSel(90));
$('sel-rotr').addEventListener('click', () => turnSel(-90));
$('sel-del').addEventListener('click', () => { deleteSel(); updateSelbar(); });
addEventListener('keydown', (e) => {
  if (typingIn(e) || dialogOpen() || canvas.isPlacing) return;
  const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
  if (mod && k === 'c') { e.preventDefault(); copySel(); }
  else if (mod && k === 'x') { e.preventDefault(); if (!refuseLocked() && copySel(true)) deleteSel(); }
  else if (mod && k === 'v') { e.preventDefault(); pasteClip(); }
  else if (mod && k === 'd') { e.preventDefault(); duplicateSel(); }
  else if (mod && k === 'a') { e.preventDefault(); canvas.setSelection(design.routes.map((_, i) => i), (design.tables ?? []).map((_, k) => k)); }
  else if (!mod && k === 'm') mirrorSel();
  else if (!mod && k === 'r') turnSel(e.shiftKey ? 90 : -90);
  else return;
  updateSelbar();
});
selbarReady = true;
updateSelbar();


// ---------- piece options (switch.scad's Customizer settings, and the underside) ----------
const { form: OPTION_FORM } = optionForm(() => design);
let optSig = '';
/** After a build: the options panel again if what applies has changed (switches appearing or going). */
/** After a build: the route cards again if which routes branch has changed (a branch's card has its lever's side). */
let branchSig = '';
function refreshRoutes() {
  const sig = JSON.stringify((canvas.overlay?.items ?? []).filter((it) => it.kind === 'points' && !it.cand).map((it) => [it.key, it.routes]));
  if (sig === branchSig) return;
  if (midEdit(document.querySelector('aside')!)) { drawWhenTyped.add(refreshRoutes); return; }
  branchSig = sig; render();
}
function refreshOptions() {
  if (JSON.stringify([design.options, design.gaugeStuds, switchesNow(), design.routes.map((r) => [r.segs.length, isMono(r), r.startEnd, r.endEnd, r.segs.some((sg) => sg.kind === 'curve' && (sg.bank ?? 0) > 0), r.own])]) === optSig) return;
  if (midEdit($('settings'))) { drawWhenTyped.add(refreshOptions); return; }
  renderOptions();
}
/** Switches in the design, as last built (undefined: not built yet). */
function switchesNow() {
  if (!hasTrack()) return false;
  const items = canvas?.overlay?.items;
  return items && items.some((it) => it.kind === 'points' && !it.off && !it.cand);
}
/** The groups whose Fine-tune is open (by id), remembered in this browser; the settings whose help is showing; the search box's text. */
const openFine: Set<string> = (() => { try { const v = JSON.parse(localStorage.getItem('btd-settings-fine') ?? 'null'); if (Array.isArray(v)) return new Set<string>(v); } catch { /* (none kept) */ } return new Set<string>(); })();
const keepFine = () => { try { localStorage.setItem('btd-settings-fine', JSON.stringify([...openFine])); } catch { /* (not kept) */ } };
const openHelp = new Set<string>();
let optQuery = '';
/** Only the settings away from their defaults listed, every tab's together (the panel's Changed button). */
let onlyChanged = false;
/** The settings' example pictures (made by scripts/option-pictures.mts; index.json: each setting's values that have them (a text's
 * empty value: none), and what each view of them shows): public/options/<key>-<value>.webp, further views <key>-<value>~2.webp and on. */
let pictured: Record<string, { values: string[]; views: string[] }> = {};
void fetch(`${import.meta.env.BASE_URL}options/index.json`).then((r) => (r.ok ? r.json() : {})).then((v: typeof pictured) => { pictured = v; renderOptions(); }).catch(() => { /* (no pictures: no buttons for them) */ });
const pictureUrl = (key: string, v: string, view = 0) => `${import.meta.env.BASE_URL}options/${key}-${v}${view ? `~${view + 1}` : ''}.webp`;
/** The enlarged picture's 3D view (made as it's first asked for), and whether it was that, not the picture, last looked at. */
let modelView: ModelView | undefined, in3d = false;
/** A setting's picture, enlarged: one of its choices from one of its views, the others a tap (or an arrow key) away, from the same place so
 * what differs shows. */
function showPicture(key: string, title: string, choices: { v: string; t: string }[], v: string, view = 0) {
  const dlg = $<HTMLDialogElement>('picture'), img = $<HTMLImageElement>('picture-img'), views = pictured[key]?.views ?? [''];
  const has = choices.filter((ch) => pictured[key]?.values.includes(ch.v));
  if (!has.length) return;
  let at = Math.max(0, has.findIndex((ch) => ch.v === v));
  // (the choice beside it in 3D: the one looked at before, or another to start with; '': none)
  let beside = has.find((_, k) => k !== at)?.v ?? '', models = 0;
  const cmp = $<HTMLSelectElement>('picture-with'), pull = $<HTMLInputElement>('picture-pull');
  const show3d = async () => {
    const ask = ++models, vs = [has[at], ...has.filter((ch) => ch.v === beside && ch.v !== has[at].v)];
    cmp.replaceChildren(new Option('nothing', ''), ...has.filter((ch) => ch.v !== has[at].v).map((ch) => new Option(ch.t, ch.v))); cmp.value = vs[1]?.v ?? '';
    $('picture-names').replaceChildren(...vs.map((ch) => { const s = document.createElement('span'); s.textContent = ch.t; return s; }));
    $('picture-cap').textContent = 'Loading the model…';
    try {
      modelView ??= new ModelView($('picture-3d'));
      const { apart } = await modelView.show(`${import.meta.env.BASE_URL}options/models/${key}.bin`, vs.map((ch) => ch.v));
      if (ask !== models) return;
      pull.parentElement!.hidden = apart === undefined; if (apart !== undefined) pull.value = String(apart);
      $('picture-cap').textContent = `Drag to turn, pinch or scroll to come closer${vs.length > 1 ? '; both turn together' : ''}.`;
    } catch { if (ask === models) $('picture-cap').textContent = 'The 3D model couldn\'t be shown here (no connection, or no 3D in this browser). The pictures are under Pictures.'; }
  };
  cmp.onchange = () => { beside = cmp.value; void show3d(); };
  pull.oninput = () => modelView?.pull(Number(pull.value));
  dlg.onclose = () => { models++; modelView?.clear(); };
  const tabs = (box: HTMLElement, names: string[], on: number, pick: (k: number) => void) => {
    box.replaceChildren(...names.map((t, k) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = t; b.setAttribute('aria-pressed', String(k === on)); b.addEventListener('click', () => { pick(k); show(); (box.children[k] as HTMLElement).focus(); }); return b; }));
    box.hidden = names.length < 2;
  };
  const show = () => {
    $('picture-title').textContent = title;
    img.src = pictureUrl(key, has[at].v, view); img.alt = `${title}: ${has[at].t}${views[view] ? `. ${views[view]}` : ''}`;
    $('picture-cap').textContent = `${has[at].t}${views[view] ? ` · ${views[view]}` : ''}`;
    tabs($('picture-choices'), has.map((ch) => ch.t), at, (k) => { if (has[k].v === beside) beside = has[at].v; at = k; });
    tabs($('picture-mode'), ['Pictures', '3D model'], in3d ? 1 : 0, (k) => { in3d = k === 1; });
    tabs($('picture-views'), views.map((t) => t || 'In place'), view, (k) => { view = k; });
    $('picture-frame').hidden = in3d; $('picture-solid').hidden = !in3d; if (in3d) { $('picture-views').hidden = true; void show3d(); }
  };
  dlg.onkeydown = (e) => { if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return; const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (!d || has.length < 2) return; e.preventDefault(); const to = (at + d + has.length) % has.length; if (has[to].v === beside) beside = has[at].v; at = to; show(); };
  $('picture-frame').classList.remove('close');
  show();
  openDialog(dlg, $('picture-close'));
}
/** A value as the settings panel says it: on or off, a text in quotes, a number with its unit (from the label: "…, mm"). */
function valueText(f: OptField, v: string) {
  if (f.check) return v === 'true' ? 'On' : 'Off';
  if (f.text) return v === 'none' ? 'Empty' : `“${v}”`;
  const unit = f.label.includes(', ') ? f.label.slice(f.label.lastIndexOf(', ') + 2) : '';
  return unit === '1 in' ? `1 in ${v}` : unit ? `${v} ${unit}` : v;
}
/** A setting's choices (or, a number or on/off, the values pictured) side by side in a modal: each one's picture, what it
 * does, its drawback, and a button to use it. */
function showChoices(f: OptField, cur: string, def: string, c: OptCtx, off: string | undefined, use: (v: string) => void) {
  const modal = $<HTMLDialogElement>('choices'), body = $('choices-body');
  $('choices-title').textContent = f.label;
  // (can't be changed now: said in the open, over the choices, not only on each greyed button)
  $('choices-why').textContent = off ? `Locked: ${off}.` : ''; $('choices-why').hidden = !off;
  body.replaceChildren();
  // (a number or on/off: its pictured values, as choices; the value now, a number compared as one)
  const same = (a: string, b: string) => a === b || (!f.choices && !f.check && !f.text && Number(a) === Number(b));
  const choices: OptChoice[] = f.choices ?? (pictured[f.key]?.values ?? []).map((v) => ({ v, t: valueText(f, v) }));
  const curV = f.text && cur === '' ? 'none' : cur, defV = f.text && def === '' ? 'none' : def;
  for (const ch of choices) {
    const isCur = same(ch.v, curV), isDef = same(ch.v, defV);
    const card = document.createElement('div'); card.className = 'choice' + (isCur ? ' current' : '');
    // (each view of it, the first the biggest; any of them enlarged by a tap)
    const pics = document.createElement('div'); pics.className = 'pics';
    if (pictured[f.key]?.values.includes(ch.v)) pictured[f.key].views.forEach((cap, k) => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'pic'; b.title = `Enlarge${cap ? `: ${cap}` : ''}`; b.setAttribute('aria-label', `Enlarge ${ch.t}${cap ? `: ${cap}` : ''}`);
      const img = document.createElement('img'); img.loading = 'lazy'; img.alt = ''; img.src = pictureUrl(f.key, ch.v, k); img.addEventListener('error', () => b.remove());
      b.append(img); if (cap) { const s2 = document.createElement('span'); s2.textContent = cap; b.append(s2); }
      b.addEventListener('click', () => showPicture(f.key, f.label, choices, ch.v, k)); pics.append(b);
    });
    const h = document.createElement('b'); h.textContent = ch.t + (isDef ? ' (default)' : '');
    card.append(pics, h);
    const why = ch.no?.(c);
    for (const [txt, cls] of [[ch.tip, ''], [ch.con && `Drawback: ${ch.con}`, 'con'], [why && (isCur ? `Not built as chosen here: ${why}.` : `Can't be picked now: ${why}.`), 'why']] as const) if (txt) { const p2 = document.createElement('p'); p2.textContent = txt; if (cls) p2.className = cls; card.append(p2); }
    const b = document.createElement('button'); b.type = 'button';
    b.textContent = isCur ? 'In use' : 'Use this'; b.disabled = isCur || !!off || !!why;
    if (off) b.title = `Locked: ${off}`;
    b.addEventListener('click', () => { use(f.text && ch.v === 'none' ? '' : ch.v); modal.close(); });
    card.append(b); body.append(card);
  }
  // (one column per choice, the window only as wide as they need: no empty space beside two)
  const n = choices.length;
  body.style.gridTemplateColumns = `repeat(${n}, minmax(0, 1fr))`;
  modal.style.width = `min(${n * 340 + 48}px, calc(100vw - 32px))`;
  openDialog(modal, $('choices-close'));
}
function renderOptions() { keepingFocus($('settings'), drawOptions); }
function drawOptions() {
  const body = $('options-body'), scroll = $('options').scrollTop;
  const o = { ...OPTION_DEFAULTS, ...design.options } as PieceOptions;
  const c: OptCtx = { o, ballast: o.ballast !== 'none', fdb: o.mechStyle !== 'tines', switches: switchesNow() };
  optSig = JSON.stringify([design.options, design.gaugeStuds, c.switches, design.routes.map((r) => [r.segs.length, isMono(r), r.startEnd, r.endEnd, r.segs.some((sg) => sg.kind === 'curve' && (sg.bank ?? 0) > 0), r.own])]);
  body.replaceChildren();
  const setOpt = (f: OptField, v: string | number | boolean) => {
    if (f.set) f.set(v); else design.options = { ...design.options, [f.key]: v };
  };
  /** One setting: a choice as cards with their pictures, a number with − and +, on or off as a switch; its help behind its ?, and why it's locked always in sight. */
  const optRow = (row: OptRow): HTMLElement => {
    const f = row.f, off = row.off;
    const cur = f.get ? f.get() : (o as unknown as Record<string, string | number | boolean>)[f.key];
    const def = f.def ?? (OPTION_DEFAULTS as unknown as Record<string, string | number | boolean>)[f.key];
    const wrap = document.createElement('div'); wrap.className = 'opt'; wrap.classList.toggle('off', !!off); wrap.classList.toggle('changed', row.changed);
    const say = (txt: string, cls = 'desc') => { const d = document.createElement('small'); d.className = cls; d.textContent = txt; wrap.append(d); };
    const take = (v: string | number | boolean, then = renderOptions) => { setOpt(f, v); coalesceNext = f.key; changed(true); then(); };
    // (the name, and ? : what it does, its range and default, and its pictures side by side)
    const name = document.createElement('span'); name.className = 'lab'; name.append(f.label);
    const help = document.createElement('div'); help.className = 'help'; help.hidden = !openHelp.has(f.key);
    const para = (txt?: string | false) => { if (txt) { const p = document.createElement('p'); p.textContent = txt; help.append(p); } };
    const chosen = f.choices?.find((ch) => ch.v === String(cur)), why = chosen?.no?.(c);
    para(f.help); if (chosen) { para(`${chosen.t}: ${chosen.tip ?? ''}`); para(chosen.con && `Drawback: ${chosen.con}`); }
    if (f.check) para(`Default: ${def === false ? 'off' : 'on'}.`);
    else if (f.choices) para(`Default: ${f.choices.find((ch) => ch.v === String(def))?.t ?? def}.`);
    else if (!f.text) { const range = f.min !== undefined && f.max !== undefined ? `${f.min} to ${f.max}` : f.min !== undefined ? `at least ${f.min}` : f.max !== undefined ? `at most ${f.max}` : ''; para([range && `Range ${range}`, def !== undefined && `default ${def}`].filter(Boolean).join(', ') + '.'); }
    if (pictured[f.key]) {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = f.choices ? 'Compare the choices' : 'See what it does';
      b.addEventListener('click', () => showChoices(f, String(cur ?? ''), String(def ?? ''), c, off, (v) => take(f.check ? v === 'true' : f.numeric || (!f.choices && !f.text) ? Number(v) : f.text ? v.toUpperCase() : v)));
      help.append(b);
    }
    const q = document.createElement('button'); q.type = 'button'; q.className = 'q'; q.textContent = '?'; q.title = `About ${f.label}`; q.setAttribute('aria-label', `About ${f.label}`); q.setAttribute('aria-expanded', String(!help.hidden));
    q.addEventListener('click', (e) => { e.preventDefault(); help.hidden = !help.hidden; q.setAttribute('aria-expanded', String(!help.hidden)); if (help.hidden) openHelp.delete(f.key); else openHelp.add(f.key); });
    const lab = (el: HTMLInputElement, stack = false) => {
      const l = field('', el); l.querySelector('span')!.replaceWith(name); name.append(q); el.disabled = !!off; el.id ||= `n${++fieldIds}`; l.htmlFor = el.id; if (stack) l.classList.add('stack');
      wrap.append(l);
    };
    if (f.choices) {
      const head = document.createElement('div'); head.className = 'olab'; name.id = `ol-${f.key}`; head.append(name, q);
      const cards = document.createElement('div'); cards.className = 'cards'; cards.setAttribute('role', 'radiogroup'); cards.setAttribute('aria-labelledby', name.id); cards.dataset.key = f.key;
      // (three short ones fit side by side)
      cards.classList.toggle('three', f.choices.length % 3 === 0 && f.choices.every((ch) => ch.t.length <= 30));
      for (const ch of f.choices) {
        const no = ch.no?.(c), l = document.createElement('label'), r = document.createElement('input'), t = document.createElement('span');
        r.type = 'radio'; r.name = `opt-${f.key}`; r.value = ch.v; r.checked = ch.v === String(cur); r.disabled = !!off || (!!no && !r.checked);
        if (pictured[f.key]?.values.includes(ch.v)) {
          const img = document.createElement('img'), big = document.createElement('button'); img.loading = 'lazy'; img.alt = ''; img.src = pictureUrl(f.key, ch.v);
          big.type = 'button'; big.className = 'enlarge'; big.textContent = '⤢'; big.title = 'Enlarge the picture'; big.setAttribute('aria-label', `Enlarge the picture of ${ch.t}`);
          big.addEventListener('click', (e) => { e.preventDefault(); showPicture(f.key, f.label, f.choices!, ch.v); });
          img.addEventListener('error', () => { img.remove(); big.remove(); }); l.append(img, big);
        }
        t.textContent = ch.t; l.classList.toggle('no', !!no); l.title = [ch.tip, ch.con && `Drawback: ${ch.con}`, no && `Not available: ${no}.`].filter(Boolean).join(' ');
        r.addEventListener('change', () => take(f.numeric ? Number(ch.v) : ch.v));
        l.prepend(r); l.append(t); cards.append(l);
      }
      wrap.append(head, help, cards);
      if (!off) wrap.append(...notNow(f.choices, String(cur), c));
      if (why) say(`Not built as chosen: ${why}.`, 'desc why');
    } else if (f.text) {
      const ti = document.createElement('input'); ti.type = 'text'; ti.value = String(cur ?? ''); ti.maxLength = 24; ti.placeholder = 'none';
      ti.addEventListener('change', () => { setOpt(f, ti.value.trim().toUpperCase()); coalesceNext = f.key; changed(); soon(() => { render(); renderOptions(); }); });
      lab(ti, true); wrap.append(help);
    } else if (f.check) {
      const cb = document.createElement('input'); cb.type = 'checkbox'; cb.setAttribute('role', 'switch'); cb.checked = cur !== false;
      cb.addEventListener('change', () => take(cb.checked));
      lab(cb); wrap.append(help);
    } else {
      const lim = (v: number) => Math.min(f.max ?? Infinity, Math.max(f.min ?? -Infinity, v));
      const n = num(Number(cur), (v) => { const x = lim(v); setOpt(f, x); coalesceNext = f.key; n.value = String(x); soon(f.rerender ? renderOptions : refreshOptions); }, f.step ?? 1);
      if (f.min !== undefined) n.min = String(f.min);
      if (f.max !== undefined) n.max = String(f.max);
      lab(n); wrap.append(help);
    }
    if (off) say(`Locked: ${off}.`, 'desc why');
    // (in the list of what's changed: what it was, and back to that)
    if (onlyChanged && row.changed) {
      const d = document.createElement('div'); d.className = 'was'; const s = document.createElement('small'); s.className = 'desc';
      s.textContent = `Default: ${f.check ? (def === false ? 'off' : 'on') : f.choices ? f.choices.find((ch) => ch.v === String(def))?.t ?? def : f.text && !def ? 'empty' : def}`;
      const b = document.createElement('button'); b.type = 'button'; b.textContent = 'Reset'; b.title = `Put ${f.label} back to its default (Undo brings it back)`; b.setAttribute('aria-label', `Reset ${f.label}`);
      b.addEventListener('click', () => { resetFields(design, [f]); changed(true); renderOptions(); }); d.append(s, b); wrap.append(d);
    }
    // (expert: the tracks that have their own, by name: this is their design default)
    if (isRouteKey(f.key)) {
      const own = design.routes.filter((r) => Object.keys(liveOwn(design, r, [f.key as RouteKey])).length).map((r) => r.name);
      if (own.length) say(`${own.length === 1 ? `1 track has its own (${own[0]})` : `${own.length} tracks have their own (${own.slice(0, 4).join(', ')}${own.length > 4 ? ' …' : ''})`}: this is the default for the rest. Their cards say.`);
    }
    return wrap;
  };
  const rowsInto = (box: HTMLElement, rows: OptRow[]) => {
    let sub: string | undefined;
    for (const row of rows) {
      if (row.under && row.under.title !== sub) {
        sub = row.under.title;
        const h = document.createElement('div'); h.className = 'sub'; h.textContent = sub;
        if (row.under.unused) h.append(absent(row.under.unused));
        box.append(h);
      }
      box.append(optRow(row));
    }
  };
  /** "not used in this design", with why in its tip. */
  const absent = (why: string) => { const ab = document.createElement('em'); ab.className = 'ab'; ab.textContent = ' not used in this design'; ab.title = `${why[0].toUpperCase()}${why.slice(1)}. These are the design's defaults: set them before drawing if you like.`; return ab; };
  // (searching: only the settings whose label, help or choices have every word in them, whatever tab they're in)
  const words = optQuery.split(/\s+/).filter(Boolean), tab = TABS.find((x) => x.id === side) ?? TABS[0];
  const views = groupView(OPTION_FORM, c, designFacts(design, c.switches), optQuery, onlyChanged);
  // (the tabs with something away from its default: a dot, however the panel's searched)
  { const all = words.length || onlyChanged ? groupView(OPTION_FORM, c, designFacts(design, c.switches)) : views;
    for (const x of TABS) { const b = $(`tab-${x.id}`), n = all.filter((g) => x.groups.includes(g.group.id)).reduce((s, g) => s + g.changed, 0); b.querySelector('.dot')?.remove(); if (n) { const dot = document.createElement('i'); dot.className = 'dot'; b.append(dot); } b.title = n ? `${x.tip}. ${n} changed from the default` : x.tip; } }
  { const n = OPTION_FORM.flatMap((s) => s.fields).filter((f) => isChanged(f, o)).length, b = $<HTMLButtonElement>('settings-changed');
    b.textContent = `Changed (${n})`; b.setAttribute('aria-pressed', String(onlyChanged)); b.title = onlyChanged ? 'Back to the tab\'s settings' : 'Only the settings changed from their defaults, from every tab'; }
  $('settings-title').textContent = onlyChanged ? 'Changed settings' : words.length ? 'Settings' : tab.title;
  const section = (gv: GroupView) => {
    const sec = gv.group, el = document.createElement('section'); el.className = 'osec'; el.dataset.group = sec.id; el.classList.toggle('absent', !!gv.unused);
    const h = document.createElement('h3'); h.textContent = sec.title; el.append(h);
    if (gv.unused) h.append(absent(gv.unused));
    if (gv.changed) {
      const rs = document.createElement('button'); rs.type = 'button'; rs.className = 'rg'; rs.textContent = `Reset ${gv.changed}`; rs.title = `Put ${gv.changed === 1 ? 'the changed setting' : `the ${gv.changed} changed settings`} in ${sec.title} back to the default (Undo brings them back)`;
      rs.addEventListener('click', () => { resetFields(design, groupFields(OPTION_FORM, sec)); changed(true); renderOptions(); }); h.append(rs);
    }
    if (sec.id === 'fits' && !words.length && !onlyChanged) {
      const box = document.createElement('div'); box.className = 'calib'; const s = document.createElement('span'); s.textContent = 'Find the fits for your printer from one small print.';
      const b = document.createElement('button'); b.type = 'button'; b.className = 'primary'; b.textContent = 'Calibrate…'; b.addEventListener('click', () => calibrate.open()); box.append(s, b); el.append(box);
    }
    if (words.length || onlyChanged) { rowsInto(el, gv.rows); return el; }
    // (what the design has no use for, and what few designs change: folded away, a line saying how many)
    const main = gv.unused ? gv.rows.filter((r) => r.changed) : gv.rows.filter((r) => r.basic && !r.under?.unused), more = gv.rows.filter((r) => !main.includes(r));
    rowsInto(el, main);
    if (more.length) {
      const d = document.createElement('details'); d.className = 'fine'; d.open = openFine.has(sec.id);
      const s = document.createElement('summary'); s.textContent = main.length ? `Fine-tune: ${more.length} more` : `${more.length} setting${more.length === 1 ? '' : 's'}`; d.append(s);
      d.addEventListener('toggle', () => { if (d.open) openFine.add(sec.id); else openFine.delete(sec.id); keepFine(); });
      rowsInto(d, more); el.append(d);
    }
    return el;
  };
  const shownViews = words.length || onlyChanged ? views : tab.groups.flatMap((id) => views.filter((g) => g.group.id === id));
  body.append(...shownViews.map(section));
  if (words.length && !views.length) { const nm = document.createElement('div'); nm.className = 'nomatch'; nm.textContent = `No ${onlyChanged ? 'changed ' : ''}setting matches “${optQuery}”.`; body.append(nm); }
  else if (onlyChanged && !views.length) { const nm = document.createElement('div'); nm.className = 'nomatch'; nm.textContent = 'Every setting is at its default.'; body.append(nm); }
  // (a track's or a stretch's own aren't the design's settings: where they are)
  if (onlyChanged) { const own = design.routes.filter((r) => r.own && Object.keys(r.own).length).map((r) => r.name); if (own.length) { const p = document.createElement('p'); p.className = 'desc'; p.textContent = `${own.length === 1 ? 'This track has' : 'These tracks have'} settings of ${own.length === 1 ? 'its' : 'their'} own, on ${own.length === 1 ? 'its card' : 'their cards'}: ${own.join(', ')}.`; body.append(p); } }
  const reset = btn('Reset every setting', () => { design.options = { ...myFits() }; renderOptions(); }, 'Every piece setting, in every tab, back to its default, and the fits to your printer\'s if you\'ve calibrated them (Undo brings them back; the gauge stays)');
  reset.classList.add('reset'); body.append(reset);
  $('options').scrollTop = scroll;
}
setSide(narrow() ? undefined : sideAt || undefined);
renderOptions();


// ---------- trackwork: hand edits to the check rails, flangeway cuts and points ----------
type TwItem = { kind: 'check' | 'groove' | 'points' | 'throw'; key: string; at: [number, number]; off?: boolean; len?: number; toe?: number; routes?: string[]; forced?: boolean; cand?: { ok: boolean; why: string }; lever?: { side: number; leverOffset: number; springLength: number; maxTine: number; edited: boolean; blade?: 'left' | 'right' } };
let twSig = '';
/** The monorail points' toes, as last built (mm). */
const monoToes = (): [number, number][] => (canvas?.overlay as { monoPoints?: [number, number][] } | undefined)?.monoPoints ?? [];
/** A joint taken apart, or joined again, from its row in the Trackwork panel: by its two tracks, as on the plan. One undo step. */
function takeJointApart(j: Joint, on: boolean) {
  const id = (i: number) => design.routes[i].name || String(i);
  setApart(design, id(j.a), id(j.b), on); twSig = '';
  changed(true); updateSelbar();
  canvas.say(on ? `Took ${jointNames(design, [j])} apart: each moves on its own now · Join puts them back together` : `Joined ${jointNames(design, [j])}: they move together again`);
}
/** Trackwork: the groups and items open (remembered), and whether only the hand-edited ones show. */
const twOpen: Set<string> = (() => { try { const v = JSON.parse(localStorage.getItem('btd-tw-open') ?? 'null'); if (Array.isArray(v)) return new Set<string>(v); } catch { /* (none kept) */ } return new Set(['g:points']); })();
const keepTw = () => { try { localStorage.setItem('btd-tw-open', JSON.stringify([...twOpen])); } catch { /* (not kept) */ } };
let twOnlyEdited = false;
function renderTrackwork(list: TwItem[]) {
  const sig = JSON.stringify([list.map((it) => [it.kind, it.key, it.off, Math.round((it.len ?? 0) * 10), it.toe, it.routes, it.forced, it.cand, it.lever && [it.lever.side, it.lever.leverOffset, it.lever.springLength]]),
    design.trackwork, design.options?.throwSide, design.options?.mechStyle, design.routes.map((r) => [r.name, r.throwSide]), monoToes(), twOnlyEdited,
    // (the joints between tracks: worked out from the design as it is now, not from the build)
    canvas.jointList().map((j) => [j.a, j.aEnd, j.b, j.bEnd, Math.round(j.s * 10), j.at, j.apart]), canvas.selItem?.kind === 'joint' && canvas.selItem,
    // (expert: where tracks run over each other, and the pairs accepted)
    design.expert?.accept, canvas.overlay?.over]);
  if (sig === twSig) return; // (don't rebuild the form under the user's fingers)
  twList = list;
  if (midEdit($('trackwork'))) { drawWhenTyped.add(twLater); return; }
  twSig = sig;
  keepingFocus($('trackwork'), () => drawTrackwork(list));
}
/** (the trackwork as last worked out, to draw once a number being typed there is taken) */
let twList: TwItem[] = [];
const twLater = () => renderTrackwork(twList);
twReady = true;
/**
 * The Trackwork panel; or, with focus, only that one item's controls into `into` (the inspector, when it's selected
 * on the plan): the same controls, the rest drawn into nothing.
 */
function drawTrackwork(list: TwItem[], focus?: { kind: keyof Trackwork; key: string }, into?: HTMLElement) {
  const body = into ?? $('trackwork-body'), scroll = $('trackwork').scrollTop; if (!focus) body.replaceChildren();
  const tw = design.trackwork ?? {};
  // (a hand edit: anything kept for it in design.trackwork)
  const editedOf = (kind: keyof Trackwork, key: string) => isEdit((tw[kind] as Record<string, unknown> | undefined)?.[key]);
  // (edits whose item isn't there any more, its route deleted or the tracks no longer meeting: listed apart, not counted as on the track)
  const left = leftOver(tw, list);
  const edits = (['points', 'throw', 'check', 'groove'] as const).reduce((n, k) => n + Object.keys(tw[k] ?? {}).filter((key) => editedOf(k, key)).length, 0) - left.length;
  const edit = <K extends keyof Trackwork>(kind: K, key: string, patch: Record<string, unknown>) => {
    const t2 = (design.trackwork ??= {}), group = ((t2[kind] ??= {}) as Record<string, Record<string, unknown>>);
    group[key] = { ...group[key], ...patch };
    changed(true);
  };
  const resetOne = (kind: keyof Trackwork, key: string) => { const g = (design.trackwork?.[kind] ?? {}) as Record<string, unknown>; delete g[key]; twSig = ''; changed(true); };
  // the bar on top: how many are edited, only those, reset them all
  const js = canvas.jointList();
  twJointShown = canvas.selItem?.kind === 'joint';
  if (!focus && (list.length || monoToes().length || left.length)) {
    const bar = document.createElement('div'); bar.className = 'twbar';
    const cnt = document.createElement('span'); cnt.className = edits ? 'chipn on' : 'chipn'; cnt.textContent = (edits ? `${edits} edited by hand` : 'Nothing edited: all as worked out') + (left.length ? ` · ${left.length} left over` : '');
    const only = document.createElement('input'); only.type = 'checkbox'; only.checked = twOnlyEdited; only.disabled = !edits;
    only.addEventListener('change', () => { twOnlyEdited = only.checked; twSig = ''; renderTrackwork(list); });
    const ol = document.createElement('label'); ol.className = 'only'; ol.append(only, document.createTextNode(' Show only edited'));
    const reset = btn('Reset all', () => { design.trackwork = {}; twSig = ''; twOnlyEdited = false; }, 'Put every check rail, flangeway cut, points set and lever back to what the app works out (points taken out put back, forced ones unforced). Undo brings them back.');
    reset.disabled = !edits && !left.length; reset.classList.add('danger');
    bar.append(cnt, ol, reset); body.append(bar);
  }
  // the edits left over: what each was, where, and a button to remove it
  if (left.length && !focus) {
    const g = document.createElement('details'); g.className = 'twg'; g.open = true;
    const sm = document.createElement('summary'); sm.textContent = 'Left over';
    const c = document.createElement('span'); c.className = 'n ed'; c.textContent = String(left.length); sm.append(c); g.append(sm);
    const why = document.createElement('div'); why.className = 'none'; why.style.marginBottom = '6px';
    why.textContent = 'Edits made by hand to trackwork that isn\'t there now (its track deleted, or the tracks no longer meet there). They do nothing; they come back into use if the trackwork does.';
    g.append(why);
    const what = { points: 'Points', throw: 'Lever', check: 'Check rail', groove: 'Flangeway cut' } as const;
    for (const lo of left) {
      const row = document.createElement('div'); row.className = 'twleft';
      const on = ((tw[lo.kind] as Record<string, { on?: [string, string, number, number] }>)[lo.key]?.on)?.[0];
      const t = document.createElement('span'); t.textContent = `${what[lo.kind]} edit${lo.at ? `, was at ${+(lo.at[0] / 8).toFixed(1)}, ${+(lo.at[1] / 8).toFixed(1)} studs` : ''}${on ? ` (on ${on})` : ''}`;
      const rm = btn('Remove', () => { delete (design.trackwork![lo.kind] as Record<string, unknown>)[lo.key]; twSig = ''; }, 'Remove this left-over edit (Undo brings it back)');
      row.append(t, rm); g.append(row);
    }
    body.append(g);
  }
  if (!list.length && !monoToes().length && !focus) { const n = document.createElement('div'); n.className = 'none'; n.textContent = 'No check rails, flangeway cuts or points in this design.'; body.append(n); $('trackwork-count').textContent = left.length ? ` (${left.length} left over)` : ''; }
  // a group of items, folding (its header stays in view)
  const group = (id: string, title: string, n: number, nEdited: number) => {
    if (focus) return document.createElement('details'); // (the inspector: no groups, drawn into nothing)
    const g = document.createElement('details'); g.className = 'twg'; g.open = twOpen.has(`g:${id}`) || (twOnlyEdited && nEdited > 0);
    const sm = document.createElement('summary'); sm.textContent = title;
    const c = document.createElement('span'); c.className = 'n'; c.textContent = nEdited ? `${n} · ${nEdited} edited` : String(n); if (nEdited) c.classList.add('ed'); sm.append(c);
    g.addEventListener('toggle', () => { if (g.open) twOpen.add(`g:${id}`); else twOpen.delete(`g:${id}`); keepTw(); });
    g.append(sm); body.append(g); return g;
  };
  // an item: its line (name, what it is now, Edited), and its settings under it when open
  // (own: one of two items with the one key (a three-way's two levers): what it's kept open by, and what Reset this does)
  const item = (g: HTMLElement, key: string, title: string, sub: string, edited: boolean, kind?: keyof Trackwork, own?: { id: string; reset: () => void }) => {
    if (focus) {
      // (the inspector: only the selected item's controls, under a line saying what it is now; the rest into nothing)
      const b2 = document.createElement('div'); b2.className = 'twb';
      if (kind !== focus.kind || key !== focus.key) return b2;
      const sb = document.createElement('small'); sb.className = 'desc'; sb.textContent = `${title}${sub ? ` · ${sub}` : ''}`; body.append(sb, b2);
      if (edited && kind) { const r = btn('Reset this', own?.reset ?? (() => resetOne(kind, key)), 'Back to what the app works out'); r.classList.add('reset1'); queueMicrotask(() => b2.append(r)); }
      return b2;
    }
    const d = document.createElement('details'); d.className = 'tw' + (edited ? ' edited' : ''); d.open = twOpen.has(`i:${own?.id ?? key}`);
    const sm = document.createElement('summary');
    const t = document.createElement('b'); t.textContent = title;
    const st = document.createElement('span'); st.className = 'sub'; st.textContent = sub;
    sm.append(t, st);
    if (edited) { const e = document.createElement('em'); e.className = 'edtag'; e.textContent = 'Edited'; e.title = 'Changed by hand from what the app works out'; sm.append(e); }
    sm.addEventListener('mouseenter', () => { canvas.highlight = key; canvas.draw(); });
    sm.addEventListener('mouseleave', () => { canvas.highlight = undefined; canvas.draw(); });
    d.addEventListener('toggle', () => { if (d.open) twOpen.add(`i:${own?.id ?? key}`); else twOpen.delete(`i:${own?.id ?? key}`); keepTw(); });
    const b2 = document.createElement('div'); b2.className = 'twb';
    d.append(sm, b2); g.append(d);
    if (edited && kind) { const r = btn('Reset this', own?.reset ?? (() => resetOne(kind, key)), 'Back to what the app works out'); r.classList.add('reset1'); queueMicrotask(() => b2.append(r)); }
    return b2;
  };
  const check = (row: HTMLElement, label: string, on: boolean, change: (v: boolean) => void, tip?: string) => {
    const i = document.createElement('input'); i.type = 'checkbox'; i.checked = on; if (tip) i.title = tip;
    i.addEventListener('change', () => change(i.checked)); row.append(field(label, i));
  };
  const show = (edited: boolean) => !!focus || !twOnlyEdited || edited;
  // (lengths said in studs, as they're set: kept in mm)
  const studsOf = (mm: number) => String(Math.round((mm / 8) * 100) / 100);
  // Joints: each place two tracks are joined (worked out from the tracks: connections.ts), or touch but were taken apart
  {
    const apart = js.filter((j) => j.apart).length, mine = twOnlyEdited ? js.filter((j) => j.apart) : js;
    if (js.length && (!twOnlyEdited || apart) && !focus) {
      const g = group('joints', 'Joints between tracks', js.length, 0), name = (i: number) => design.routes[i]?.name || `Route ${i + 1}`;
      if (apart) { const c = g.querySelector('summary .n')!; c.textContent = `${js.length} · ${apart} taken apart`; c.classList.add('ed'); }
      const picked = canvas.selItem?.kind === 'joint' ? jointsOf(canvas.selItem, js) : [];
      for (const j of mine) {
        const key = `joint:${name(j.a)}:${j.aEnd}:${name(j.b)}`, twice = js.filter((q) => (q.a === j.a && q.b === j.b) || (q.a === j.b && q.b === j.a)).length > 1;
        const row = item(g, key, `${name(j.a)} and ${name(j.b)}`, `${j.bEnd ? 'end to end' : `${name(j.a)} off ${name(j.b)}'s side`} · ${j.apart ? 'taken apart' : 'joined'}`, false);
        const d2 = row.parentElement as HTMLDetailsElement, sm = d2.querySelector('summary')!;
        if (picked.includes(j)) d2.style.boxShadow = 'inset 3px 0 0 var(--accent)';
        // (hovered: ringed on the plan; clicked: selected there, as a click on the joint itself selects it. The row's
        // open or shut is noted here first: selecting draws the panel again, before the click has opened the row)
        sm.addEventListener('mouseenter', () => { canvas.highlightAt = j.at; canvas.draw(); });
        sm.addEventListener('mouseleave', () => { canvas.highlightAt = undefined; canvas.draw(); });
        sm.addEventListener('click', () => { if (d2.open) twOpen.delete(`i:${key}`); else twOpen.add(`i:${key}`); keepTw(); canvas.highlightAt = undefined; canvas.selectItem({ kind: 'joint', route: j.a, other: j.b }); });
        const n = document.createElement('div'); n.className = 'none'; n.style.marginBottom = '6px';
        n.textContent = `${jointWhere(design, j)}, at ${+j.at[0].toFixed(1)}, ${+j.at[1].toFixed(1)} (studs). ${j.apart ? 'Taken apart: they touch, but each moves and is reshaped on its own.' : 'Joined: they move together, and one reshaped takes the other along.'}${twice ? ` ${name(j.a)} and ${name(j.b)} meet twice: both joints are taken apart or joined together.` : ''}`;
        const bar = document.createElement('div'); bar.className = 'row';
        const flip = document.createElement('button'); flip.type = 'button'; flip.textContent = j.apart ? 'Join' : 'Take apart';
        flip.title = j.apart ? `Join ${name(j.a)} and ${name(j.b)} again: they move together` : `Take ${name(j.a)} and ${name(j.b)} apart here: they still touch, but each moves and is reshaped on its own`;
        flip.addEventListener('click', () => { takeJointApart(j, !j.apart); });
        bar.append(flip); row.append(n, bar);
      }
    }
  }
  // Tracks that run over each other (closer than their sleepers, nearly parallel): each pair the build found, warned of
  // or accepted ("I mean this", accept.ts: a maker's set has a curve beside a switch so); and the pairs accepted before
  {
    const pairs = new Map<string, { a: string; b: string; at?: [number, number]; ok: boolean }>(), keyOf = (a: string, b: string) => [a, b].sort().join('\n');
    for (const o of canvas.overlay?.over ?? []) if (!pairs.has(keyOf(...o.routes))) pairs.set(keyOf(...o.routes), { a: o.routes[0], b: o.routes[1], at: o.at, ok: accepted(design, o.routes[0], o.routes[1]) });
    for (const x of design.expert?.accept ?? []) if (!pairs.has(keyOf(...x.routes))) pairs.set(keyOf(...x.routes), { a: x.routes[0], b: x.routes[1], ok: true });
    const mine = [...pairs.values()].filter((p) => show(p.ok));
    if (mine.length && !focus) {
      const nOk = mine.filter((p) => p.ok).length, g = group('close', 'Tracks that run over each other', mine.length, nOk);
      for (const p of mine) {
        const row = item(g, `close:${p.a}:${p.b}`, p.a === p.b ? `${p.a} over itself` : `${p.a} and ${p.b}`, p.ok ? 'accepted: no warning' : 'warned of', p.ok);
        const sm = (row.parentElement as HTMLDetailsElement).querySelector('summary')!;
        if (p.at) { const at: [number, number] = [p.at[0] / 8, p.at[1] / 8]; sm.addEventListener('mouseenter', () => { canvas.highlightAt = at; canvas.draw(); }); sm.addEventListener('mouseleave', () => { canvas.highlightAt = undefined; canvas.draw(); }); }
        const n = document.createElement('div'); n.className = 'none'; n.style.marginBottom = '6px';
        n.textContent = `${p.at ? `Closer than their sleepers, nearly parallel, at ${+(p.at[0] / 8).toFixed(1)}, ${+(p.at[1] / 8).toFixed(1)} (studs). ` : 'They don\'t run over each other now. '}${p.ok ? 'Accepted: you mean them to, so the build doesn\'t warn; the place is marked on the plan. Trains on both at once would still hit.' : 'The build warns that trains on them would hit. If they are meant to (a curve beside a switch, as a maker\'s set has them), accept it.'}`;
        const bar = document.createElement('div'); bar.className = 'row';
        const b = document.createElement('button'); b.type = 'button'; b.textContent = p.ok ? 'Warn of it again' : 'I mean this: don\'t warn';
        b.title = p.ok ? `Take the mark off: the build warns where ${p.a} and ${p.b} run over each other` : `${p.a} and ${p.b} run this close on purpose: no warning for the two, a mark on the plan instead`;
        b.addEventListener('click', () => { setAccept(design, p.a, p.b, !p.ok); changed(true); });
        bar.append(b); row.append(n, bar);
      }
    }
  }
  // Points: one per toe (a three-way's splits share one), built or taken out; and the near misses, to force points there
  {
    const keys = [...new Set(list.filter((it) => it.kind === 'points').map((it) => it.key))];
    if (keys.length) {
      const g = group('points', 'Points', keys.length, keys.filter((k) => editedOf('points', k)).length);
      let n = 0, m = 0;
      for (const key of keys) {
        const its = list.filter((it) => it.kind === 'points' && it.key === key), st = canvas.pointsState(key), cand = its.find((it) => it.cand)?.cand;
        const cur = design.trackwork?.points?.[key] ?? {}, ed = editedOf('points', key);
        if (!show(ed)) { if (st.state === 'cand') m++; else n++; continue; }
        if (st.state === 'cand') {
          const row = item(g, key, `Could be points ${++m}`, st.forced ? (st.ok ? 'forced' : 'forced · too far off to build') : 'not built', ed, 'points');
          const why = document.createElement('div'); why.className = 'none'; why.textContent = `${cand?.why ?? ''}${cand?.ok ? '' : ': too far off to force (redraw it to start on the track)'}`; row.append(why);
          check(row, 'Force points here', st.forced, () => canvas.togglePoints(key), 'Make points here though the track end is a hair off the other track');
        } else {
          const ids = [...new Set(its.flatMap((it) => it.routes ?? []))];
          const sub = [ids.join(' / '), st.state === 'off' ? 'taken out' : st.forced ? 'forced' : '', cur.toe ? `moved ${cur.toe > 0 ? '+' : ''}${studsOf(cur.toe)} studs` : '', cur.heel ? `blades ${studsOf(cur.heel)} studs longer` : '', cur.single === 'straight' ? 'the straighter track\'s blade moves' : '', cur.mech ? (cur.mech === 'tines' ? 'on tines' : 'blades on top') : '', cur.bladeStyle ? `${cur.bladeStyle === 'simple' ? 'rigid' : cur.bladeStyle} blades` : '', cur.blades ? `${cur.blades === 1 ? 'one moving blade' : 'two moving blades'}` : '', cur.drop?.length ? `without ${cur.drop.join(', ')}` : ''].filter(Boolean).join(' · ');
          const row = item(g, key, `Points ${++n}`, sub, ed, 'points');
          check(row, 'Built (off: both tracks\' rails run through as plain track)', st.state === 'built', () => canvas.togglePoints(key));
          // (thrown in the 3D view, to see how they work: display only)
          if (st.state === 'built') {
            const can = throwSetsNow.has(key), bt = document.createElement('button'), now = can ? setFor(key) : undefined;
            bt.type = 'button'; bt.className = 'throwbtn'; bt.textContent = 'Throw'; bt.disabled = !can;
            bt.title = can ? 'Moves these points\' blades, slider and lever to their next route in the 3D view, to see how they work. The printed parts don\'t change.' : 'These points have no moving parts in the 3D view (bought, or not built yet).';
            bt.addEventListener('click', () => { throwPoints(key); });
            const f = field('In the 3D view', bt), sp = document.createElement('small');
            sp.className = 'desc'; sp.textContent = !can ? 'Nothing to throw here.' : now ? `Set for ${now.id}.` : 'Set as assembled.';
            f.append(sp); row.append(f);
          }
          // (a three-way: each route in it or not; one taken out leaves a two-way for the others)
          if (ids.length > 2 && !cur.off) for (const id of ids) check(row, `${id} in the points`, !cur.drop?.includes(id), (v) => {
            const drop = (cur.drop ?? []).filter((d2) => d2 !== id).concat(v ? [] : [id]);
            edit('points', key, { drop: drop.length ? drop : undefined });
          });
          if (st.state === 'built') { const i = num((cur.toe ?? 0) / 8, (v) => edit('points', key, { toe: v * 8 }), 0.125, 'How far the points are moved along their track from where they\'re worked out, studs.', LIMITS.twToe); row.append(field('Moved along, studs', i)); }
          // (the blades lengthened: a two-way's)
          if (st.state === 'built') {
            const i = num((cur.heel ?? 0) / 8, (v) => edit('points', key, { heel: v > 0 ? v * 8 : undefined }), 0.125, ids.length > 2 ? 'A three-way\'s blades are as long as they\'re worked out.'
              : 'How much longer the blades are than they\'re worked out (their heels where the rails are just far enough apart), studs. Longer blades swing through a smaller angle; they need the room between the rails further along clear of other track.', LIMITS.twHeel);
            i.disabled = ids.length > 2; row.append(field('Blades lengthened, studs', i));
          }
          // (one moving blade: which; with two, or a three-way, said why it isn't a choice)
          if (st.state === 'built') {
            const sel = document.createElement('select'), one = (design.options?.pointBlades ?? OPTION_DEFAULTS.pointBlades) === 1 && (cur.mech ?? design.options?.mechStyle ?? OPTION_DEFAULTS.mechStyle) !== 'tines' && ids.length === 2;
            for (const [v, t] of [['curved', 'The curved track\'s (default)'], ['straight', 'The straighter track\'s']]) { const o = document.createElement('option'); o.value = v; o.textContent = t; sel.append(o); }
            sel.value = cur.single ?? 'curved'; sel.disabled = !one;
            sel.title = one ? 'Which blade moves, with one moving blade (Moving blades: One). Default: the blade on the more curved track. The straighter track\'s: for points whose curved-side blade would lie where another track crosses in (a slip\'s); the wheels are then steered at the other rail.'
              : ids.length > 2 ? 'A three-way keeps both blades.' : 'Only with one moving blade (Switches: points, Moving blades: One, blades on top): both blades move here.';
            sel.addEventListener('change', () => edit('points', key, { single: sel.value === 'straight' ? 'straight' : undefined }));
            row.append(field('Moving blade', sel));
          }
          // (expert, stage 5c: this set's own blade shape and moving blades, over the design's)
          if (st.state === 'built' && expertTools) {
            // (this set's own mechanism, else the design's: what its blade settings go by)
            const mechD = design.options?.mechStyle ?? OPTION_DEFAULTS.mechStyle, mech = cur.mech ?? mechD;
            const pick = (label: string, prop: 'bladeStyle' | 'blades' | 'mech', opts: [string, string][], dflt: string, tip: string, off?: string) => {
              const sel = document.createElement('select');
              sel.append(new Option(`As the design: ${opts.find(([v]) => v === dflt)?.[1] ?? dflt}`, ''), ...opts.map(([v, t]) => new Option(t, v)));
              sel.value = cur[prop] === undefined ? '' : String(cur[prop]); sel.disabled = !!off; sel.title = off ? `Locked: ${off}` : tip;
              sel.addEventListener('change', () => edit('points', key, { [prop]: sel.value === '' ? undefined : prop === 'blades' ? Number(sel.value) : sel.value }));
              const fl = field(label, sel); fl.classList.add('stack'); if (off) fl.append(lockNote(off)); row.append(fl);
            };
            pick('Mechanism, these points', 'mech', [['plates', 'Blades on top, on pins'], ['tines', 'Under the bed, on spring tines']], mechD ?? 'plates',
              'These points\' mechanism: its bed, the floor under its throw and its moving parts are that mechanism\'s. Default: the design\'s.', ids.length > 2 ? 'a three-way keeps the design\'s' : undefined);
            const plates = mech === 'plates' ? undefined : 'only with blades on top (Mechanism, these points; or Settings › Points: Mechanism)';
            pick('Blade shape, these points', 'bladeStyle', [['sprung', 'Sprung'], ['simple', 'Rigid'], ['prototype', 'Rigid, realistic']], design.options?.bladeStyle ?? OPTION_DEFAULTS.bladeStyle ?? 'sprung', 'These points\' blades. Default: the design\'s.', plates);
            pick('Moving blades, these points', 'blades', [['2', 'Two'], ['1', 'One (single point)']], String(design.options?.pointBlades ?? OPTION_DEFAULTS.pointBlades), 'How many of these points\' blades move. Default: the design\'s.', plates ?? (ids.length > 2 ? 'a three-way keeps both blades' : undefined));
          }
        }
      }
    }
  }
  const names = { throw: ['Levers', 'Lever'], check: ['Check rails', 'Check rail'], groove: ['Flangeway cuts', 'Flangeway cut'] } as const;
  for (const kind of ['throw', 'check', 'groove'] as const) {
    const its = list.filter((it) => it.kind === kind);
    if (!its.length) continue;
    // (one of a three-way's two levers: edited where it has an edit of its own)
    const edOf = (it: (typeof its)[number]) => (it.lever?.blade ? it.lever.edited : editedOf(kind, it.key));
    const g = group(kind, names[kind][0], its.length, its.filter(edOf).length);
    its.forEach((it, n) => {
      const cur = ((design.trackwork?.[kind] ?? {}) as Record<string, Record<string, number | boolean | string>>)[it.key] ?? {}, ed = edOf(it);
      if (!show(ed)) return;
      let sub: string;
      if (kind === 'throw' && it.lever) { const ls = leverSide(design, it as unknown as OverlayItem, (canvas.overlay?.items ?? [])); sub = `${ls.side} · ${(it.lever.leverOffset / 8).toFixed(2).replace(/\.?0+$/, '')} studs out`; }
      else sub = [it.len ? `${studsOf(it.len)} studs` : '', it.off ? 'taken out' : '', cur.d0 ? `start ${Number(cur.d0) > 0 ? '+' : ''}${studsOf(Number(cur.d0))}` : '', cur.d1 ? `end ${Number(cur.d1) > 0 ? '+' : ''}${studsOf(Number(cur.d1))}` : '', cur.shift ? `moved in ${cur.shift} mm` : '', cur.open ? 'open frog' : '', cur.through ? 'the rail runs through' : ''].filter(Boolean).join(' · ');
      // (a three-way's two levers: each its own, by its side; set back, the other's stays)
      const blade = it.lever?.blade;
      const setEach = (v: number | undefined) => { const gg = ((design.trackwork ??= {}).throw ??= {}), e = eachLever(gg[it.key], blade!, v); if (Object.keys(e).length) gg[it.key] = e; else delete gg[it.key]; twSig = ''; changed(true); };
      const row = item(g, it.key, `${names[kind][1]} ${n + 1}`, sub, ed, kind, blade && { id: `${it.key}:${blade}`, reset: () => setEach(undefined) });
      // (studs: the value kept in mm, shown and set in studs)
      const numField = (label: string, prop: string, step: number, range: Range, studs = false) => {
        const k = studs ? 8 : 1;
        row.append(field(label, num(((cur[prop] as number) ?? 0) / k, (v) => edit(kind, it.key, { [prop]: v * k }), step, '', range)));
      };
      if (kind === 'check') {
        numField('Longer at the start, studs', 'd0', 0.125, LIMITS.twEnd, true); numField('Longer at the end, studs', 'd1', 0.125, LIMITS.twEnd, true); numField('Moved in from the rail, mm', 'shift', 0.1, LIMITS.twShift);
        check(row, 'Take it out', !!cur.off, (v) => edit(kind, it.key, { off: v }));
      } else if (kind === 'groove') {
        numField('Longer at the start, studs', 'd0', 0.125, LIMITS.twGrooveEnd, true); numField('Longer at the end, studs', 'd1', 0.125, LIMITS.twGrooveEnd, true);
        // (expert, stage 5b: an open frog, or the rail run through uncut)
        if (expertTools) {
          check(row, 'Open frog: cut down to the bed', !!cur.open, (v) => edit(kind, it.key, { open: v || undefined, ...(v && { through: undefined }) }), 'The rail is cut away to the bed\'s top all along this cut, not just its head to the flangeway\'s depth. Default: off. Drawback: nothing holds the wheel\'s tread over the gap.');
          check(row, 'The rail runs through: not cut', !!cur.through, (v) => edit(kind, it.key, { through: v || undefined, ...(v && { open: undefined }) }), `${it.routes?.[0] ?? 'This track'}'s rail is left whole here. Default: off. Drawback: wheels on ${it.routes?.[1] ?? 'the other track'} can't pass (the build warns).`);
        }
      } else if (kind === 'throw' && it.lever) {
        // (drag the lever on the plan, or set it here; Auto: as the route or the options say)
        const lv = it.lever, ls = leverSide(design, it as unknown as OverlayItem, (canvas.overlay?.items ?? []));
        const side = document.createElement('select');
        const auto = ls.by === 'hand' ? 'Auto (as the route or the settings say)' : `Auto: ${ls.side} (${ls.why})`;
        for (const [v, l] of [['auto', auto], ['left', 'Left'], ['right', 'Right']]) side.append(new Option(l, v));
        side.value = ls.by === 'hand' ? ls.side : 'auto';
        side.title = 'Left or right as you face along the points from their toe';
        // (one of a three-way's two levers: its side isn't a choice)
        if (blade) { side.disabled = true; side.title = `Not a choice here: ${ls.why}`; }
        side.addEventListener('change', () => {
          const t2 = (design.trackwork ??= {}), gg = (t2.throw ??= {}), e = { ...gg[it.key] };
          if (side.value === 'auto') delete e.side; else e.side = side.value as 'left' | 'right';
          if (Object.keys(e).length) gg[it.key] = e; else delete gg[it.key];
          changed(true);
        });
        const sf = field('Side', side); sf.classList.add('stack'); if (blade) sf.append(lockNote(ls.why)); row.append(sf);
        const out = num(lv.leverOffset / 8, (v) => (blade ? setEach(v * 8) : edit('throw', it.key, { leverOffset: v * 8 })), 0.125, 'How far out past the track the lever is, studs.', LIMITS.twLeverOut);
        row.append(field('Out past the track, studs', out));
        // (expert, stage 5c: the throw bar moved along the points, whole studs; with blades on top)
        if (expertTools && !blade) {
          const mechHere = design.options?.mechStyle ?? OPTION_DEFAULTS.mechStyle;
          const sh = num(Number(cur.throwShift ?? 0), (v) => edit('throw', it.key, { throwShift: Math.round(v) || undefined }), 1, 'How far the throw bar is moved along the points from where it\'s worked out, whole studs (+: towards the heel). Range -5 to 5, default 0. Set by hand, the app no longer moves it to clear other track.', LIMITS.twThrowShift);
          sh.disabled = mechHere !== 'plates'; if (sh.disabled) sh.title = 'Locked: only with blades on top (on spring tines the lever\'s place is the tines\' length)';
          const shf = field('Throw bar moved along, studs', sh); row.append(shf);
          if (sh.disabled) { shf.classList.add('stack'); shf.append(lockNote('only with blades on top (on spring tines the lever\'s place is the tines\' length)')); }
        }
        if (leverSlides(design)) {
          const tine = num(lv.springLength / 8, (v) => edit('throw', it.key, { springLength: Math.min(lv.maxTine, Math.max(16, v * 8)) }), 0.125); tine.min = '2'; tine.max = String(Math.floor(lv.maxTine / 8 * 8) / 8);
          row.append(field('Spring tines (shorter: the lever nearer the heel), studs', tine));
        }
      }
    });
  }
  // (monorail points: what they are, and that they're built as drawn)
  if (monoToes().length && !twOnlyEdited && !focus) {
    const g = group('mono', 'Monorail points', monoToes().length, 0);
    monoToes().forEach((q, k) => {
      const row = item(g, `mono:${k}`, `Monorail points ${k + 1}`, `at ${(q[0] / 8).toFixed(0)}, ${(q[1] / 8).toFixed(0)} studs`, false);
      const n2 = document.createElement('div'); n2.className = 'none';
      n2.textContent = 'LEGO\'s points, built where the routes part: 32 studs straight, the branch ending 20 studs on and 8 to the side. The lever is beside the straight exit, away from the branch. To move them, redraw the routes; their clearance is in Settings › Fits.';
      row.append(n2);
    });
  }
  if (focus) return;
  $('trackwork').scrollTop = scroll;
  $('trackwork-count').textContent = list.length || monoToes().length ? ` (${edits ? `${edits} edited` : 'none edited'}${left.length ? `, ${left.length} left over` : ''})` : left.length ? ` (${left.length} left over)` : '';
}

// The toolbar's menus (File, Parts, Help): each opens under its button, and shuts once one of its items is chosen
for (const menu of document.querySelectorAll<HTMLElement>('.menu[popover]')) {
  const btn = document.querySelector<HTMLElement>(`[popovertarget="${menu.id}"]`)!;
  menu.addEventListener('toggle', (e) => {
    const open = (e as ToggleEvent).newState === 'open';
    btn.setAttribute('aria-expanded', String(open));
    if (!open) return;
    const r = btn.getBoundingClientRect(), w = menu.offsetWidth;
    // (under its button; the tools', beside it; kept on the page)
    const beside = !!btn.closest('#tools') && !narrow();
    menu.style.top = `${Math.round(Math.max(8, Math.min(beside ? r.top : r.bottom + 4, innerHeight - menu.offsetHeight - 8)))}px`;
    menu.style.left = `${Math.round(Math.max(8, Math.min(beside ? r.right + 6 : r.left, innerWidth - w - 8)))}px`;
    (menu.querySelector<HTMLElement>('button:not(:disabled), a'))?.focus();
  });
  menu.addEventListener('click', (e) => { if ((e.target as Element).closest('button, a')) menu.hidePopover(); });
  // (a finger on the plan or the 3D view, which take the touch for themselves, didn't shut it: any press outside it and its button does)
  addEventListener('pointerdown', (e) => { if (menu.matches(':popover-open') && !menu.contains(e.target as Node) && !btn.contains(e.target as Node)) menu.hidePopover(); }, true);
  // (up and down move between the items)
  menu.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const items = [...menu.querySelectorAll<HTMLElement>('button:not(:disabled), a')], i = items.indexOf(document.activeElement as HTMLElement);
    items[(i + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus();
    e.preventDefault();
  });
}
