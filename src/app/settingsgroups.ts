// The settings panel's groups: which settings belong together (by what they are about), in a fixed order, what shows
// in each (a feature that's off is its switch alone), which groups the design doesn't use, and what's away from its
// default. Pure: the panel (main.ts) only draws what this says. The settings themselves are in settings.ts.
import { type Design, hasCoupons, isMono, OPTION_DEFAULTS, type PieceOptions, setCoupons } from './design';
import type { OptCtx, OptField, OptSection } from './settings';

/** What the design has, for marking the groups it doesn't use. */
export interface Facts { tracks: boolean; train: boolean; mono: boolean; switches: boolean | undefined; banked: boolean; buffers: boolean; /** fit coupons (Test print 11) */ coupons?: boolean }
export function designFacts(d: Design, switches: boolean | undefined): Facts {
  const routes = d.routes.filter((r) => r.segs.length);
  return {
    tracks: routes.length > 0, train: routes.some((r) => !isMono(r)), mono: routes.some(isMono), switches,
    banked: d.routes.some((r) => !isMono(r) && r.segs.some((sg) => sg.kind === 'curve' && (sg.bank ?? 0) > 0)),
    buffers: d.routes.some((r) => r.startEnd === 'buffer' || r.endEnd === 'buffer'),
    coupons: hasCoupons(d),
  };
}

type Need = 'train' | 'mono' | 'switches' | 'banked' | 'buffers' | 'coupons';
/** A heading inside a group; needs: what a design must have for the settings under it to apply (as a group's). */
export interface Sub { title: string; needs?: Need }
export interface Group {
  id: string; title: string;
  /** the design must have this for the group to apply: set before drawing, it's still a design default */
  needs?: Need;
  /** the settings in it, in order; a heading over the one it names, and those after it up to the next */
  keys: string[]; subs?: Record<string, string | Sub>;
}
/**
 * Every setting in one group, once (a test checks it): what's asked first and most first (the printer, its fits), then
 * how track is cut and joined, what it's made of from the rails down, switches, and what few designs have. A fit is in
 * Fits whatever it's of: they are all found the same way, from a print.
 */
export const GROUPS: Group[] = [
  { id: 'bed', title: 'Printer', keys: ['printBedX', 'printBedY'] },
  { id: 'fits', title: 'Fits', keys: ['studFit', 'antistudFit', 'axleFit', 'trackFitTol', 'pointClearance', 'btEyeHole', 'monoAntistudFit', 'monoSwitchFit', 'couponStudFit', 'couponAntistudFit', 'couponStep', 'couponCount'],
    subs: { studFit: 'LEGO', trackFitTol: 'Track in its ballast', pointClearance: { title: 'Points and throws', needs: 'switches' }, monoAntistudFit: { title: 'Monorail', needs: 'mono' }, couponStudFit: { title: 'Fit coupons (Test print 11)', needs: 'coupons' } } },
  { id: 'cuts', title: 'Cutting and joints', keys: ['cutParts', 'splitTrack', 'pieceLengthStuds', 'baseplate', 'baseplateX', 'baseplateY', 'studsAtCuts', 'pathSquare', 'jointCuts', 'slipCuts', 'joint', 'axleStuds', 'tongueRails', 'endSupports'],
    subs: { cutParts: 'Cutting', joint: 'Joints' } },
  { id: 'ends', title: 'Track ends and buffer stops', needs: 'train', keys: ['pegOnBallast', 'axleHoles', 'bufferStyle', 'bufferPostPlates', 'bufferBeamBottom', 'bufferBeamTop', 'bufferPinHoles'],
    subs: { pegOnBallast: 'Track ends', bufferStyle: { title: 'Buffer stops', needs: 'buffers' } } },
  { id: 'track', title: 'Track and sleepers', needs: 'train', keys: ['gaugeStuds', 'sleepers', 'sleeperWidthStuds', 'sleeperGapStuds', 'tiesPastFrog', 'diamondBed', 'raisedOn'],
    subs: { tiesPastFrog: 'Where tracks meet', raisedOn: 'Raised track' } },
  { id: 'ballast', title: 'Ballast', needs: 'train', keys: ['ballast', 'ballastLeftStuds', 'ballastRightStuds', 'ballastEnds', 'trackBallast'] },
  { id: 'under', title: 'Studs and underside', needs: 'train', keys: ['curveStuds', 'studsFullPitch', 'bottomStyle', 'undersideGrid', 'grip'], subs: { curveStuds: 'Studs on top', bottomStyle: 'Underneath' } },
  { id: 'check', title: 'Check rails and flangeways', needs: 'train', keys: ['checkRailLen', 'checkRailW', 'checkRailFlare', 'flangeway', 'flangewayDepth'] },
  { id: 'points', title: 'Points', needs: 'switches', subs: { pointsPieces: 'Spring tines' },
    keys: ['mechStyle', 'pointBlades', 'bladeStyle', 'bladeRelief', 'bladeLip', 'pointThrow', 'springPreload', 'pointsPieces', 'pointsModule', 'springThickness', 'springLength', 'bladeDiscD'] },
  { id: 'levers', title: 'Levers and throws', needs: 'switches', keys: ['throwStyle', 'leverHousing', 'slipLevers', 'threeWayLevers', 'boxedThrow', 'throwAction', 'throwSide', 'leverOffset', 'throwBallast'] },
  { id: 'bank', title: 'Banked curves', needs: 'banked', keys: ['bankRampAt', 'bankRampStuds', 'bankClimb'] },
  { id: 'bought', title: 'Bought track', needs: 'train', keys: ['legoTrack', 'boughtBallast'] },
  { id: 'labels', title: 'Labels', keys: ['labelText', 'labelSize', 'labelGauge', 'labelParts', 'monoLabels'], subs: { monoLabels: { title: 'Monorail', needs: 'mono' } } },
  { id: 'mono', title: 'Monorail', needs: 'mono', subs: { monoEndStuds: 'Ends', monoBank: 'Banked curves', monoSupportStuds: 'Supports' },
    keys: ['monoEndStuds', 'monoAxleHoles', 'monoAxleLengthStuds', 'monoLegoAntistud', 'monoBank', 'monoBankRampStuds',
      'monoSupportStuds', 'monoSupportBricks', 'monoSupportPlates', 'monoSupportBaseXStuds', 'monoSupportBaseYStuds', 'monoSupportAntistud', 'monoSupportBaseStuds', 'monoSupportSolid', 'monoRampJoint'] },
];
/** The panel's tabs: the groups in each, in order. */
export interface Tab { id: string; title: string; icon: string; tip: string; groups: string[] }
export const TABS: Tab[] = [
  { id: 'track', title: 'Track', icon: 'i-rail', tip: 'What the track is made of: sleepers, ballast, studs, bought pieces', groups: ['track', 'ballast', 'under', 'bought', 'check', 'bank'] },
  { id: 'switches', title: 'Switches', icon: 'i-switch', tip: 'The switches\' points, levers and throws', groups: ['points', 'levers'] },
  { id: 'cutting', title: 'Cutting', icon: 'i-cut', tip: 'The print bed, how track is cut into parts, and how the parts join', groups: ['bed', 'cuts'] },
  { id: 'ends', title: 'Ends', icon: 'i-end', tip: 'Track ends and buffer stops', groups: ['ends'] },
  { id: 'fits', title: 'Fits', icon: 'i-target', tip: 'How tightly it all fits LEGO and itself, and Calibrate', groups: ['fits'] },
  { id: 'mono', title: 'Monorail', icon: 'i-mono', tip: 'Monorail beams, banked curves and supports', groups: ['mono'] },
  { id: 'labels', title: 'Labels', icon: 'i-text', tip: 'What is engraved under the parts', groups: ['labels'] },
];
/** The settings most designs are made with: always listed. The others are under Fine-tune, unless they've been changed. */
const BASIC = new Set(['printBedX', 'printBedY', 'studFit', 'antistudFit', 'axleFit', 'trackFitTol', 'cutParts', 'splitTrack', 'pieceLengthStuds', 'baseplate', 'baseplateX', 'baseplateY', 'joint', 'axleStuds',
  'pegOnBallast', 'axleHoles', 'bufferStyle', 'sleepers', 'gaugeStuds', 'ballast', 'ballastLeftStuds', 'ballastRightStuds', 'trackBallast', 'curveStuds', 'grip', 'bladeStyle', 'pointBlades',
  'throwStyle', 'leverHousing', 'throwSide', 'threeWayLevers', 'bankRampAt', 'legoTrack', 'labelText', 'labelSize', 'monoLabels', 'monoEndStuds', 'monoAxleHoles', 'monoBank', 'monoSupportStuds', 'monoSupportBricks']);

/** Where a setting is in the panel, as a message says it: "Settings › Fits". */
export const whereSet = (key: string): string => `Settings › ${GROUPS.find((g) => g.keys.includes(key))!.title}`;

const UNUSED: Record<Need, string> = {
  train: 'no train track in this design', mono: 'no monorail in this design', switches: 'no switches in this design yet',
  banked: 'no curve is banked in this design', buffers: 'no route ends in a buffer stop', coupons: 'no fit coupons in this design (Templates › Test prints › Test print 11)',
};
/** Why the group (or the settings under a heading) doesn't apply to this design (undefined: it does, or the design is empty). */
export function unusedWhy(g: { needs?: Need }, f: Facts): string | undefined {
  if (!g.needs || !f.tracks) return undefined;
  const has = g.needs === 'switches' ? f.switches !== false : g.needs === 'train' ? f.train : g.needs === 'mono' ? f.mono : g.needs === 'banked' ? f.banked : g.needs === 'coupons' ? !!f.coupons : f.buffers;
  return has ? undefined : UNUSED[g.needs];
}

/** Is any track dropped into a seat in printed ballast: its own, printed apart, or bought track. */
export const seated = (c: OptCtx) => c.ballast && (c.o.trackBallast === 'apart' || (c.o.legoTrack ?? 'lego') !== 'print');
/** A feature that's off: the settings only it uses aren't listed (searching still finds them, locked). */
const HIDDEN_WHEN: Record<string, (c: OptCtx) => boolean> = {
  sleeperWidthStuds: (c) => c.ballast || c.o.sleepers !== 'sleepers', sleeperGapStuds: (c) => c.ballast || c.o.sleepers !== 'sleepers',
  ballastLeftStuds: (c) => !c.ballast, ballastRightStuds: (c) => !c.ballast, ballastEnds: (c) => !c.ballast,
  trackBallast: (c) => !c.ballast, trackFitTol: (c) => !seated(c),
  btEyeHole: (c) => c.o.throwStyle !== 'bricktracks',
  bottomStyle: (c) => !c.ballast, undersideGrid: (c) => c.ballast,
  labelSize: (c) => !c.o.labelText, labelGauge: (c) => !c.o.labelText, labelParts: (c) => !c.o.labelText,
  // (Cut into print parts: No: nothing is cut, so how it would be isn't asked)
  splitTrack: (c) => c.o.cutParts === 'no', baseplate: (c) => c.o.cutParts === 'no', studsAtCuts: (c) => c.o.cutParts === 'no', pathSquare: (c) => c.o.cutParts === 'no',
  jointCuts: (c) => c.o.cutParts === 'no', slipCuts: (c) => c.o.cutParts === 'no',
  pieceLengthStuds: (c) => c.o.cutParts === 'no' || c.o.splitTrack !== 'lengths', baseplateX: (c) => c.o.cutParts === 'no' || !((c.o.baseplate ?? 0) > 0), baseplateY: (c) => c.o.cutParts === 'no' || !((c.o.baseplate ?? 0) > 0),
  axleStuds: (c) => c.o.joint !== 'axle' && c.o.joint !== 'flataxle', pegOnBallast: (c) => !c.ballast, axleHoles: (c) => c.o.ballast !== 'buddy',
  // (the blades-on-top mechanism's settings, and the tines')
  pointBlades: (c) => !c.fdb, bladeStyle: (c) => !c.fdb, bladeRelief: (c) => !c.fdb, bladeLip: (c) => !c.fdb, throwAction: (c) => !c.fdb, leverHousing: (c) => !c.fdb || (c.o.throwStyle ?? 'built-in') !== 'built-in', boxedThrow: (c) => !c.fdb, slipLevers: (c) => !c.fdb,
  pointsPieces: (c) => c.fdb, pointsModule: (c) => c.fdb, springThickness: (c) => c.fdb, springLength: (c) => c.fdb, bladeDiscD: (c) => c.fdb,
  throwBallast: (c) => !c.ballast,
  bufferPostPlates: (c) => c.o.bufferStyle !== 'blocks', bufferPinHoles: (c) => c.o.bufferStyle !== 'blocks',
  boughtBallast: (c) => c.o.ballast === 'none' || (c.o.legoTrack ?? 'lego') === 'print',
  monoAxleLengthStuds: (c) => c.o.monoAxleHoles === false,
  monoSupportBricks: (c) => !((c.o.monoSupportStuds ?? 0) > 0), monoSupportPlates: (c) => !((c.o.monoSupportStuds ?? 0) > 0), monoSupportBaseXStuds: (c) => !((c.o.monoSupportStuds ?? 0) > 0),
  monoSupportBaseYStuds: (c) => !((c.o.monoSupportStuds ?? 0) > 0), monoSupportAntistud: (c) => !((c.o.monoSupportStuds ?? 0) > 0),
  monoSupportBaseStuds: (c) => !((c.o.monoSupportStuds ?? 0) > 0), monoSupportSolid: (c) => !((c.o.monoSupportStuds ?? 0) > 0), monoRampJoint: (c) => !((c.o.monoSupportStuds ?? 0) > 0),
};

export interface Row { f: OptField; /** always listed (else under Fine-tune) */ basic: boolean; /** the heading it's under in its group, and why the design has no use for what's there */ under?: { title: string; unused?: string }; /** heading over it */ sub?: string; /** why what's under that heading isn't used in this design */ subUnused?: string; /** why it can't be changed now */ off?: string; /** a feature that's off: listed only when searched for */ hidden: boolean; changed: boolean }
export interface GroupView {
  group: Group; rows: Row[]; /** how many settings are away from their default */ changed: number; total: number;
  /** settings not listed because their feature is off */ hiddenCount: number; unused?: string; summary: string;
}
const same = (a: unknown, b: unknown) => (typeof a === 'number' || typeof b === 'number' ? Math.abs(Number(a) - Number(b)) < 1e-9 : String(a) === String(b));
const dflt = (f: OptField) => f.def ?? (OPTION_DEFAULTS as unknown as Record<string, unknown>)[f.key];
const value = (f: OptField, o: PieceOptions) => (f.get ? f.get() : (o as unknown as Record<string, unknown>)[f.key]);
/** Is this setting away from its default? (a text: empty is the default) */
export function isChanged(f: OptField, o: PieceOptions): boolean {
  const v = value(f, o), d = dflt(f);
  return f.check ? (v !== false) !== (d !== false) : f.text ? String(v ?? '') !== String(d ?? '') : !same(v, d);
}
/** The text a search looks in. */
export const searchText = (f: OptField) => [f.label, f.help, ...(f.choices ?? []).flatMap((ch) => [ch.t, ch.tip])].join(' ').toLowerCase();
/** The groups as the panel shows them, for this design's options and facts, and a search (words that must all be in a setting's text); or, onlyChanged, just the settings away from their defaults, one the panel hides now with them. */
export function groupView(form: OptSection[], c: OptCtx, facts: Facts, query = '', onlyChanged = false): GroupView[] {
  const fields = new Map(form.flatMap((s) => s.fields).map((f) => [f.key, f]));
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const out: GroupView[] = [];
  for (const g of GROUPS) {
    const rows: Row[] = [];
    let changed = 0, hiddenCount = 0, total = 0;
    // (the heading the settings are under now, and whether it's still to be shown: over the first of them that's listed)
    let sub: Sub | undefined, due = false;
    for (const key of g.keys) {
      const f = fields.get(key); if (!f) continue;
      total++;
      const s = g.subs?.[key];
      if (s) { sub = typeof s === 'string' ? { title: s } : s; due = true; }
      // (the fit coupons' ladder: only a design with coupons lists it, an empty one neither)
      const hidden = (HIDDEN_WHEN[key]?.(c) ?? false) || (sub?.needs === 'coupons' && !facts.coupons), ch = isChanged(f, c.o);
      if (ch) changed++;
      if (onlyChanged && !ch) continue;
      if (words.length ? !words.every((w) => searchText(f).includes(w)) : hidden && !onlyChanged) { if (hidden && sub?.needs !== 'coupons') hiddenCount++; continue; }
      rows.push({ f, basic: BASIC.has(key) || ch, ...(sub && { under: { title: sub.title, unused: unusedWhy(sub, facts) } }), ...(due && sub && { sub: sub.title, subUnused: unusedWhy(sub, facts) }), off: f.off?.(c), hidden, changed: ch });
      due = false;
    }
    if ((words.length || onlyChanged) && !rows.length) continue;
    const unused = unusedWhy(g, facts);
    out.push({ group: g, rows, changed, total, hiddenCount, unused, summary: changed ? `${changed} changed` : '' });
  }
  return out;
}
/** Back to the default for these settings (a group's "Reset group"): the options dropped; the gauge (a design field) set to its default. */
export function resetFields(d: Design, fields: OptField[]) {
  const o = { ...d.options } as Record<string, unknown>;
  for (const f of fields) { if (f.key === 'gaugeStuds') f.set?.(f.def ?? 4); else delete o[f.key]; }
  d.options = o as Design['options'];
  // (the fit coupons are set out from their settings: again, from the defaults)
  if (hasCoupons(d) && fields.some((f) => f.key.startsWith('coupon'))) setCoupons(d);
}
/** The settings of a group, in its order. */
export const groupFields = (form: OptSection[], g: Group): OptField[] => g.keys.flatMap((k) => form.flatMap((s) => s.fields).filter((f) => f.key === k));
