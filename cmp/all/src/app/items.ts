// What the plan's selection holds, by kind (expert mode, docs/expert-mode.md, The editor): tracks and tables as
// ever, and the things an expert edits on their own: a cut across a track, a cut path, a stretch of a track with its
// own settings, a joint between two tracks. Here: the typed ids, the one hit test that knows each kind's shape, what
// each is called, where a dragged stretch may go, what the Expert tools switch shows, and what the Pick list lets a
// click take. Pure: no canvas, nothing built. (More kinds come with the later stages: sleepers, rails, points.)
import { type Design, type DRoute, isMono } from './design';
import type { Joint } from './connections';
import type { CutPath } from './cutpaths';
import { liveOwn } from './overrides';
import { follow } from './planner';
import { cleanCuts, cutLength, cutProblem, liveCuts } from './routecuts';
import { cutSegs, nearestAlong } from './splitmerge';
import { type Stretch, STRETCH_MIN } from './stretches';
import { railEditAt, railEditCount, railEditText, railPieces, type RailSide, type RailWhat } from './railedits';
import { freeDistance, freeText } from './freeparts';
import { planSleepers, type SleeperEdit, sleeperEditText, type SleeperLay, sharedOf } from './sleeperedits';
import { isEdit } from './twfollow';
import { type Conn, connText } from './connectors';
import { labelDistance, labelItemText } from './labelitems';
import { type Edge, type EdgeSide, edgeText } from './ballastedges';
import { type AppArea, appAreaDistance, areaDistance, areaText, cornersOf, type StudsOffArea } from './studsoff';

type End = 'start' | 'end';
/**
 * One selected thing. A cut and a stretch go by their track (its place in the design's list) and their place in its
 * list; a cut path by its id; a joint by a track and its end that is joined (every joint at that end), or by its two
 * tracks (other: every joint between the two).
 */
export type Item =
  | { kind: 'route'; route: number }
  | { kind: 'table'; table: number }
  | { kind: 'cut'; route: number; k: number }
  | { kind: 'cutpath'; id: string }
  | { kind: 'stretch'; route: number; k: number }
  | { kind: 'joint'; route: number; end?: End; other?: number }
  /** a sleeper of a track: by its edit's place (`at`, studs along; an added one: `add`), or, not edited yet, by where the app lays it */
  | { kind: 'sleeper'; route: number; at: number; add?: true }
  /** a rail edit of a track: a gap, a stretch of guard rails or a check rail added by hand, by its place in its list */
  | { kind: 'rail'; route: number; what: RailWhat; k: number }
  /** the trackwork the app works out, by its key in `Design.trackwork` (expert): points, a lever and its throw bar, a check rail, a flangeway cut (a frog) */
  | { kind: 'tw'; tw: TwKind; key: string; /** (stage 5, points) one of the set's two blades: 0 (its part '-a'), 1 ('-b') */ blade?: 0 | 1 }
  /** (stage 3) one running rail of a track: piece k of the rail on `side` (what's left of it between stretches taken out); out: the k-th stretch of it taken out */
  | { kind: 'run'; route: number; side: RailSide; k: number; out?: true }
  /** (stage 4) a rail or a sleeper laid by hand, by its id (Design.expert.free) */
  | { kind: 'free'; id: string }
  /** (stage 6) an end connector: a track's own end, or a joint where its track is cut into parts (at: studs along it; auto: one of the app's, no hand cut there yet) */
  | { kind: 'conn'; route: number; end?: End; at?: number; auto?: true }
  /** (stage 6) a label under a part: placed by hand (id, Design.expert.labels), or the app's (part: the part it's under, as the build named it) */
  | { kind: 'label'; id?: string; part?: string }
  /** (stage 7) a ballast edge: a track's side, the whole track's own (k left out) or a stretch's (k: its place in the track's list) */
  | { kind: 'ballast'; route: number; side: EdgeSide; k?: number }
  /** (stage 7) a stud-off area: made by hand (id, Design.expert.studsOff), or the app's room for a points set's moving parts (app: the points' key) */
  | { kind: 'studsoff'; id?: string; app?: string };
/** The kinds of trackwork the app works out, as `Design.trackwork` keeps their edits. */
export type TwKind = 'points' | 'throw' | 'check' | 'groove';
export const isTw = (k: unknown): k is TwKind => k === 'points' || k === 'throw' || k === 'check' || k === 'groove';
/** What each is called on its own. */
export const TW_NAMES: Record<TwKind, string> = { points: 'Points', throw: 'Lever and throw bar', check: 'Check rail', groove: 'Frog (flangeway cut)' };
export type ItemKind = Item['kind'];
/** The kinds that are selected one at a time, beside the tracks and tables. */
export type OwnItem = Exclude<Item, { kind: 'route' | 'table' }>;

/** The kinds that can be selected several at once (a box round them, or added one by one): cuts across tracks and cut paths. */
export type BoxItem = Extract<OwnItem, { kind: 'cut' | 'cutpath' }>;
export const boxable = (it: Item | undefined): it is BoxItem => it?.kind === 'cut' || it?.kind === 'cutpath';

export const sameItem = (a: Item | undefined, b: Item | undefined) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

// ---------- the hit test ----------
/** Which part of an item a point is on: how a press there drags it (a path's corner, a stretch's end, or the whole). */
export type HitPart = 'body' | 'corner' | 'from' | 'to';
export interface Hit {
  item: OwnItem; part: HitPart;
  /** (a path's corner) which */
  corner?: number;
  /** how far the point is from it, studs; and its rank: the smaller things first (lower), so a cut on a stretch can be picked */
  d: number; rank: number;
}
export interface HitCtx {
  /** how near counts, studs: to a line (a cut, a path's run), and to a point (a corner, a stretch's end, a joint) */
  near: number; point: number;
  /** which kinds are looked for */
  kinds: readonly OwnItem['kind'][];
  paths?: readonly CutPath[];
  joints?: readonly Joint[];
  /** the tracks whose stretches can be picked (the selected track's; every track's when only stretches are picked) */
  stretchesOf?: readonly number[];
  /** the item selected now: its corners and ends come first */
  selected?: Item;
  /** the tracks whose sleepers can be picked, and how each one's are laid (undefined: it has no separate sleepers) */
  sleepersOf?: readonly number[]; layOf?: (i: number) => SleeperLay | undefined;
  /** the tracks whose rail edits can be picked */
  railsOf?: readonly number[];
  /** (stage 3) the tracks whose running rails can be picked, one rail at a time, and each one's rails' offset from its centre line (studs) */
  runsOf?: readonly number[]; railOff?: (i: number) => number;
  /** (stage 4) which of the rails and sleepers laid by hand can be picked, and the design's sleeper width (studs) */
  freeKinds?: readonly ('rail' | 'sleeper')[]; sleeperW?: number;
  /** (stage 6) the end connectors on the plan (connectors.ts connectorsOf) */
  conns?: readonly Conn[];
  /** (stage 6) the labels on the plan: each one's item, where it is (studs), its way (degrees), its text and capitals' height (mm) */
  labels?: readonly { item: Extract<OwnItem, { kind: 'label' }>; at: [number, number]; heading: number; text: string; cap?: number }[];
  /** (stage 7) the ballast edges on the plan (ballastedges.ts ballastEdges) */
  edges?: readonly Edge[];
  /** (stage 7) the stud-off areas made by hand, and the app's for its points' moving parts */
  studsOff?: readonly StudsOffArea[]; appAreas?: readonly AppArea[];
}
const RANK = { corner: 0, selEnd: 1, cut: 2, gap: 2.5, path: 3, joint: 4, conn: 4.5, end: 5, label: 5.05, free: 5.1, rail: 5.2, run: 5.3, ballast: 5.4, sleeper: 5.5, area: 5.6, appArea: 5.7, stretch: 6 };
/** Is a hit on the selected item's own corner or end? A press takes those before a track's end under them. */
export const takesFirst = (h: Hit) => h.rank <= RANK.selEnd;
/** Half the width of a track's band on the plan (its sleepers), studs: where a click picks the track. */
export const bandHalf = (d: Design, r: DRoute) => ((r.gaugeStuds ?? d.gaugeStuds) + 1) / 2 + 1.5;
const segOff = (q: readonly number[], a: readonly number[], b: readonly number[]) => {
  const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy, k = l2 ? Math.max(0, Math.min(1, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / l2)) : 0;
  return Math.hypot(q[0] - a[0] - k * dx, q[1] - a[1] - k * dy);
};
/** Where a route is, s studs along it from its start. */
export function placeAlong(r: DRoute, s: number) { return follow(r, cutSegs(r.segs, Math.max(0, s))[0]); }

/**
 * The cuts, cut paths, stretches and joints under a point of the plan (studs), the one a press takes first: the
 * selected path's corners and the selected stretch's ends, then cuts across a track, paths, joints, stretches' ends,
 * stretches; of one rank the nearest first. A locked track's cuts and stretches aren't picked (they can't be moved).
 */
export function hitItems(d: Design, w: [number, number], c: HitCtx): Hit[] {
  const out: Hit[] = [], sel = c.selected, want = (k: OwnItem['kind']) => c.kinds.includes(k);
  if (want('cutpath')) for (const p of c.paths ?? []) {
    const item: OwnItem = { kind: 'cutpath', id: p.id };
    if (sel?.kind === 'cutpath' && sel.id === p.id) p.pts.forEach((q, k) => { const dd = Math.hypot(q[0] - w[0], q[1] - w[1]); if (dd < c.point) out.push({ item, part: 'corner', corner: k, d: dd, rank: RANK.corner }); });
    let best = Infinity;
    for (let k = 1; k < p.pts.length; k++) best = Math.min(best, segOff(w, p.pts[k - 1], p.pts[k]));
    if (best < c.near) out.push({ item, part: 'body', d: best, rank: RANK.path });
  }
  if (want('cut')) d.routes.forEach((r, i) => {
    if (!r.cuts?.length || r.locked) return;
    // (a track further from the point than it is long: not looked along)
    if (Math.hypot(w[0] - r.x, w[1] - r.y) > cutLength(r) + 8) return;
    const half = ((r.gaugeStuds ?? d.gaugeStuds) + 4) / 2;
    for (const at of liveCuts(r)) {
      const q = placeAlong(r, at), h = (q.heading * Math.PI) / 180, dx = w[0] - q.x, dy = w[1] - q.y;
      const along = Math.abs(-dx * Math.sin(h) + dy * Math.cos(h));
      if (along < c.near && Math.abs(dx * Math.cos(h) + dy * Math.sin(h)) < half + c.near) out.push({ item: { kind: 'cut', route: i, k: r.cuts.indexOf(at) }, part: 'body', d: along, rank: RANK.cut });
    }
  });
  if (want('joint')) for (const j of c.joints ?? []) {
    const dd = Math.hypot(j.at[0] - w[0], j.at[1] - w[1]);
    if (dd < c.point) out.push({ item: { kind: 'joint', route: j.a, end: j.aEnd }, part: 'body', d: dd, rank: RANK.joint });
  }
  if (want('stretch')) for (const i of c.stretchesOf ?? []) {
    const r = d.routes[i];
    if (!r?.stretches?.length || r.locked || isMono(r)) continue;
    if (Math.hypot(w[0] - r.x, w[1] - r.y) > cutLength(r) + 8) continue;
    const n = nearestAlong(r, w), L = cutLength(r);
    if (n.dist > bandHalf(d, r) + 0.25) continue;
    r.stretches.forEach((st, k) => {
      const to = Math.min(st.to, L);
      if (st.from > L) return;
      const item: OwnItem = { kind: 'stretch', route: i, k }, mine = sel?.kind === 'stretch' && sel.route === i && sel.k === k;
      const dFrom = Math.abs(n.s - st.from), dTo = Math.abs(n.s - to), end = dFrom <= dTo ? 'from' : 'to', de = Math.min(dFrom, dTo);
      if (de < c.point) out.push({ item, part: end, d: de, rank: mine ? RANK.selEnd : RANK.end });
      else if (n.s >= st.from && n.s <= to) out.push({ item, part: 'body', d: n.dist, rank: RANK.stretch });
    });
  }
  if (want('sleeper')) for (const i of c.sleepersOf ?? []) {
    const r = d.routes[i], lay = c.layOf?.(i);
    if (!r || !lay || r.locked || isMono(r)) continue;
    if (Math.hypot(w[0] - r.x, w[1] - r.y) > cutLength(r) + 8 + 24) continue;
    const n = nearestAlong(r, w), half = bandHalf(d, r) + 0.25;
    if (n.dist > half + 24) continue;
    for (const q of planSleepers(r, lay).laid) {
      const dd = Math.abs(n.s - q.at);
      if (dd <= lay.w / 2 + 0.1 && n.dist <= half + Math.max(q.e?.left ?? 0, q.e?.right ?? 0)) out.push({ item: { kind: 'sleeper', route: i, at: q.e ? q.e.at : q.from!, ...(q.e?.add && { add: true as const }) }, part: 'body', d: dd, rank: RANK.sleeper });
    }
    // (one taken out: still there to click, where it was, to put it back)
    for (const e of r.sleeperEdits ?? []) if (e.off && Math.abs(n.s - e.at) <= lay.w / 2 + 0.1 && n.dist <= half) out.push({ item: { kind: 'sleeper', route: i, at: e.at, ...(e.add && { add: true as const }) }, part: 'body', d: Math.abs(n.s - e.at), rank: RANK.sleeper });
  }
  // (rail edits: a gap where its bar is drawn, on its rail; a stretch of guard rails or a check rail all along it, between the rails)
  if (want('rail')) for (const i of c.railsOf ?? []) {
    const r = d.routes[i], e = r?.railEdits;
    if (!r || !e || r.locked || isMono(r)) continue;
    if (Math.hypot(w[0] - r.x, w[1] - r.y) > cutLength(r) + 8) continue;
    const n = nearestAlong(r, w), L = cutLength(r);
    if (n.dist > bandHalf(d, r) + 0.25) continue;
    (e.gaps ?? []).forEach((g, k) => {
      const dd = Math.abs(n.s - Math.min(L, g.at)), q = placeAlong(r, Math.min(L, g.at)), h = (q.heading * Math.PI) / 180, lat = (w[0] - q.x) * Math.cos(h) + (w[1] - q.y) * Math.sin(h);
      // (on its side of the centre line, a gap in one rail: so the two rails' gaps at one place are told apart)
      if (dd < c.point && (g.side === 'both' || (g.side === 'left' ? lat < 0.5 : lat > -0.5))) out.push({ item: { kind: 'rail', route: i, what: 'gap', k }, part: 'body', d: dd, rank: RANK.gap });
    });
    for (const what of ['guard', 'check'] as const) ((what === 'guard' ? e.guards : e.checks) ?? []).forEach((st, k) => {
      if (st.from > L || n.s < st.from || n.s > Math.min(st.to, L)) return;
      const q = placeAlong(r, n.s), h = (q.heading * Math.PI) / 180, lat = (w[0] - q.x) * Math.cos(h) + (w[1] - q.y) * Math.sin(h);
      if (st.side && (st.side === 'left' ? lat > 0.5 : lat < -0.5)) return;
      out.push({ item: { kind: 'rail', route: i, what, k }, part: 'body', d: n.dist, rank: RANK.rail });
    });
  }
  // (stage 3: a running rail, one at a time: on its line; a piece of it, or a stretch of it taken out, where the press is
  // along; the selected piece's ends to drag it longer or shorter)
  if (want('run')) for (const i of c.runsOf ?? []) {
    const r = d.routes[i];
    if (!r || r.locked || isMono(r)) continue;
    const L = cutLength(r);
    if (Math.hypot(w[0] - r.x, w[1] - r.y) > L + 8) continue;
    const n = nearestAlong(r, w), off = c.railOff?.(i) ?? bandHalf(d, r) - 1.5;
    if (n.s < -0.01 || n.s > L + 0.01 || n.dist > off + c.near) continue;
    const q = placeAlong(r, Math.max(0, Math.min(L, n.s))), h = (q.heading * Math.PI) / 180, lat = (w[0] - q.x) * Math.cos(h) + (w[1] - q.y) * Math.sin(h);
    const dl = Math.abs(Math.abs(lat) - off);
    if (dl > c.near) continue;
    const side: RailSide = lat < 0 ? 'left' : 'right', ps = railPieces(L, r.railEdits, side);
    const k = ps.findIndex((p) => n.s >= p.from - 0.01 && n.s <= p.to + 0.01);
    if (k >= 0) {
      const p = ps[k], mine = sel?.kind === 'run' && !sel.out && sel.route === i && sel.side === side && sel.k === k;
      if (mine && Math.abs(n.s - p.from) < c.point) out.push({ item: { kind: 'run', route: i, side, k }, part: 'from', d: Math.abs(n.s - p.from), rank: RANK.selEnd });
      else if (mine && Math.abs(n.s - p.to) < c.point) out.push({ item: { kind: 'run', route: i, side, k }, part: 'to', d: Math.abs(n.s - p.to), rank: RANK.selEnd });
      else out.push({ item: { kind: 'run', route: i, side, k }, part: 'body', d: dl, rank: RANK.run });
      continue;
    }
    const ok = (r.railEdits?.out ?? []).filter((o) => o.side === side).findIndex((o) => n.s >= o.from && n.s <= o.to);
    if (ok >= 0) out.push({ item: { kind: 'run', route: i, side, k: ok, out: true }, part: 'body', d: dl, rank: RANK.run });
  }
  // (stage 4: a rail or a sleeper laid by hand, on or off any track: on it; the selected rail's ends to drag)
  if (want('free')) for (const f of d.expert?.free ?? []) {
    if (!(c.freeKinds ?? []).includes(f.kind)) continue;
    const dd = freeDistance(f, w, c.sleeperW ?? 2), mine = sel?.kind === 'free' && sel.id === f.id;
    if (mine && f.kind === 'rail') {
      const da = Math.hypot(w[0] - f.a[0], w[1] - f.a[1]), db = Math.hypot(w[0] - f.b[0], w[1] - f.b[1]);
      if (Math.min(da, db) < c.point) { out.push({ item: { kind: 'free', id: f.id }, part: da <= db ? 'from' : 'to', d: Math.min(da, db), rank: RANK.selEnd }); continue; }
    }
    if (dd <= (f.kind === 'rail' ? c.near : 0.01)) out.push({ item: { kind: 'free', id: f.id }, part: 'body', d: dd, rank: RANK.free });
  }
  // (stage 6: an end connector, at its spot; a label, on its box)
  if (want('conn')) for (const cn of c.conns ?? []) {
    const dd = Math.hypot(cn.x - w[0], cn.y - w[1]);
    if (dd < c.point) out.push({ item: { kind: 'conn', route: cn.route, ...(cn.end ? { end: cn.end } : { at: cn.at, ...(cn.auto && { auto: true as const }) }) }, part: 'body', d: dd, rank: RANK.conn });
  }
  if (want('label')) for (const lb of c.labels ?? []) {
    const dd = labelDistance(lb, lb.text, lb.cap, w);
    if (dd < c.near) out.push({ item: lb.item, part: 'body', d: dd, rank: RANK.label });
  }
  // (stage 7: a ballast edge, on its line, where along it the press is; on the side of the centre line it's on)
  if (want('ballast')) for (const e of c.edges ?? []) {
    const r = d.routes[e.route];
    if (!r || r.locked) continue;
    if (Math.hypot(w[0] - r.x, w[1] - r.y) > cutLength(r) + e.off + 8) continue;
    const n = nearestAlong(r, w);
    if (n.s < e.from - 0.01 || n.s > e.to + 0.01) continue;
    const q = placeAlong(r, n.s), h = (q.heading * Math.PI) / 180, lat = (w[0] - q.x) * Math.cos(h) + (w[1] - q.y) * Math.sin(h);
    if ((e.side === 'left') !== (lat < 0)) continue;
    const dl = Math.abs(Math.abs(lat) - e.off);
    if (dl < c.near) out.push({ item: { kind: 'ballast', route: e.route, side: e.side, ...(e.k !== undefined && { k: e.k }) }, part: 'body', d: dl, rank: RANK.ballast });
  }
  // (stage 7: a stud-off area by hand, in it or on its sides; the selected one's corners to drag; the app's, in its room)
  if (want('studsoff')) {
    for (const a of c.studsOff ?? []) {
      const mine = sel?.kind === 'studsoff' && sel.id === a.id;
      if (mine) { const ks = cornersOf(a).map((q, k) => ({ k, dd: Math.hypot(q[0] - w[0], q[1] - w[1]) })).filter((x) => x.dd < c.point).sort((x, y) => x.dd - y.dd); if (ks.length) { out.push({ item: { kind: 'studsoff', id: a.id }, part: 'corner', corner: ks[0].k, d: ks[0].dd, rank: RANK.selEnd }); continue; } }
      const dd = areaDistance(a, w);
      if (dd < c.near) out.push({ item: { kind: 'studsoff', id: a.id }, part: 'body', d: dd, rank: RANK.area });
    }
    for (const a of c.appAreas ?? []) { const dd = appAreaDistance(a, w); if (dd < c.near) out.push({ item: { kind: 'studsoff', app: a.key }, part: 'body', d: dd, rank: RANK.appArea }); }
  }
  return out.sort((a, b) => a.rank - b.rank || a.d - b.d);
}
/** The edit a selected sleeper has (its place in its track's list; -1: none yet, it's as the app lays it). */
export function sleeperEditAt(r: Pick<DRoute, 'sleeperEdits'> | undefined, item: { at: number; add?: true }): number {
  return (r?.sleeperEdits ?? []).findIndex((e) => Math.abs(e.at - item.at) < 0.005 && !!e.add === !!item.add);
}
/** A selected sleeper's edit as it is (none yet: just its place). */
export const sleeperEditOf = (r: Pick<DRoute, 'sleeperEdits'> | undefined, item: { at: number; add?: true }): SleeperEdit => r?.sleeperEdits?.[sleeperEditAt(r, item)] ?? { at: item.at, ...(item.add && { add: true as const }) };

/**
 * How far along a route a point is (studs from its start), carried on past its ends: a point beyond the end is
 * further along than the route is long, one before the start less than 0. (What a dragged stretch goes by: so it
 * can say the track ends here when the pointer is past it.)
 */
export function alongBeyond(r: DRoute, p: [number, number]): number {
  const n = nearestAlong(r, p), L = cutLength(r);
  const past = (q: { x: number; y: number; heading: number }) => { const h = (q.heading * Math.PI) / 180; return -(p[0] - q.x) * Math.sin(h) + (p[1] - q.y) * Math.cos(h); };
  if (n.s >= L - 1e-6) return L + Math.max(0, past(follow(r, r.segs)));
  if (n.s <= 1e-6) return Math.min(0, past(r));
  return n.s;
}

// ---------- what each is called ----------
const nameOf = (d: Design, i: number) => d.routes[i]?.name || `Route ${i + 1}`;
/** The joints an item stands for: every joint at its track's end, or every joint between its two tracks. */
export function jointsOf(item: Item | undefined, js: readonly Joint[]): Joint[] {
  if (item?.kind !== 'joint') return [];
  const { route, end, other } = item;
  if (other !== undefined) return js.filter((j) => (j.a === route && j.b === other) || (j.a === other && j.b === route));
  return js.filter((j) => (j.a === route && j.aEnd === end) || (j.b === route && j.bEnd === end));
}
/** Where a joint is, in words: "A's end on B's start", "A's start on B's side, 12 studs along". */
export function jointWhere(d: Design, j: Joint): string {
  return `${nameOf(d, j.a)}'s ${j.aEnd} on ${nameOf(d, j.b)}'s ${j.bEnd ?? `side, ${+j.s.toFixed(1)} studs along`}`;
}
/** What an item is, for the selection bar and its card: "Cut across Main, 12 studs from its start". Undefined: it isn't there any more. */
export function itemLabel(d: Design, item: Item, js: readonly Joint[] = []): string | undefined {
  switch (item.kind) {
    case 'route': return d.routes[item.route] ? nameOf(d, item.route) : undefined;
    case 'table': { const t = d.tables?.[item.table]; return t ? t.name || `Table ${item.table + 1}` : undefined; }
    case 'cut': { const at = d.routes[item.route]?.cuts?.[item.k]; return at === undefined ? undefined : `Cut across ${nameOf(d, item.route)}, ${+at.toFixed(2)} studs from its start`; }
    case 'cutpath': { const k = (d.expert?.cutPaths ?? []).findIndex((p) => p.id === item.id); return k < 0 ? undefined : `Cut path ${k + 1}`; }
    case 'stretch': { const st = d.routes[item.route]?.stretches?.[item.k]; return st ? `Stretch ${item.k + 1} of ${nameOf(d, item.route)}, ${st.from} to ${st.to} studs` : undefined; }
    case 'sleeper': { const r = d.routes[item.route]; if (!r) return undefined; const e = r.sleeperEdits?.[sleeperEditAt(r, item)], txt = e ? sleeperEditText(e) : ''; return `Sleeper of ${nameOf(d, item.route)}, ${+item.at.toFixed(2)} studs from its start${txt ? `: ${txt}` : ''}`; }
    case 'rail': { const e = railEditAt(d.routes[item.route]?.railEdits, item.what, item.k); return e ? `${railEditText(e, item.what)}, on ${nameOf(d, item.route)}` : undefined; }
    case 'tw': return item.blade !== undefined ? `Blade ${item.blade === 0 ? 'a' : 'b'} of the points` : TW_NAMES[item.tw];
    case 'free': { const f = d.expert?.free?.find((q) => q.id === item.id); return f ? freeText(f) : undefined; }
    case 'conn': return d.routes[item.route] ? connText(d, item) : undefined;
    case 'label': { if (!item.id) return labelItemText(undefined, item.part); const l = d.expert?.labels?.find((q) => q.id === item.id); return l ? labelItemText(l) : undefined; }
    case 'ballast': return edgeText(d, item);
    case 'studsoff': { if (!item.id) return 'Stud-off area, the points\' room (the app\'s)'; const a = d.expert?.studsOff?.find((q) => q.id === item.id); return a ? areaText(a) : undefined; }
    case 'run': {
      const r = d.routes[item.route];
      if (!r) return undefined;
      if (item.out) { const o = (r.railEdits?.out ?? []).filter((q) => q.side === item.side)[item.k]; return o ? `The ${item.side} rail of ${nameOf(d, item.route)} taken out, ${+o.from.toFixed(2)} to ${+o.to.toFixed(2)} studs` : undefined; }
      const p = railPieces(cutLength(r), r.railEdits, item.side)[item.k];
      return p ? `The ${item.side} rail of ${nameOf(d, item.route)}, ${+p.from.toFixed(2)} to ${+p.to.toFixed(2)} studs` : undefined;
    }
    case 'joint': {
      const mine = jointsOf(item, js), names = [...new Set(mine.flatMap((j) => [j.a, j.b]))].map((i) => nameOf(d, i));
      if (!mine.length) return undefined;
      return `Joint between ${names.length <= 3 ? names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1] : `${names.slice(0, 2).join(', ')} and ${names.length - 2} more`}${mine.every((j) => j.apart) ? ', taken apart' : ''}`;
    }
  }
}

// ---------- stretches dragged on the plan ----------
/** Where a dragged stretch is put, and why it stopped short of the pointer (undefined: it didn't). */
export interface StretchPut { from: number; to: number; why?: string }
/** The whole studs a stretch may lie between: the stretch before it (or the track's start) and the one after (or its end). */
function room(r: Pick<DRoute, 'segs' | 'stretches'>, k: number): { lo: number; hi: number; L: number; before?: number; after?: number } {
  const st = r.stretches ?? [], L = cutLength(r);
  return { lo: k > 0 ? st[k - 1].to : 0, hi: k < st.length - 1 ? st[k + 1].from : Math.ceil(L - 1e-9), L, ...(k > 0 && { before: k }), ...(k < st.length - 1 && { after: k + 2 }) };
}
const startMost = (L: number) => Math.max(0, Math.floor(L - STRETCH_MIN + 1e-9));
const whyLo = (m: { lo: number; before?: number }) => (m.before !== undefined ? `Stretch ${m.before} ends at ${m.lo}: stretches can't run over each other` : 'The track starts here');
const whyHi = (m: { hi: number; L: number; after?: number }) => (m.after !== undefined ? `Stretch ${m.after} starts at ${m.hi}: stretches can't run over each other` : `The track ends here (${+m.L.toFixed(1)} studs long)`);
const SHORT = `A stretch is at least ${STRETCH_MIN} studs long`;

/**
 * Route r's stretch k with one end dragged to s studs along the track: on a whole stud, never past the track's end
 * or into the stretch beside it, never under STRETCH_MIN long; why says what held it when the pointer is further on.
 */
export function dragStretchEnd(r: Pick<DRoute, 'segs' | 'stretches'>, k: number, end: 'from' | 'to', s: number): StretchPut {
  const st = r.stretches![k], m = room(r, k), want = Math.round(s);
  if (end === 'from') {
    const max = Math.min(st.to - STRETCH_MIN, startMost(m.L));
    if (max < m.lo) return { from: st.from, to: st.to, why: SHORT };
    const from = Math.min(max, Math.max(m.lo, want));
    return { from, to: st.to, ...(want < m.lo ? { why: whyLo(m) } : want > max && { why: st.to - STRETCH_MIN <= startMost(m.L) ? SHORT : `The track is ${+m.L.toFixed(1)} studs long: a stretch starts at ${startMost(m.L)} at most` }) };
  }
  const min = st.from + STRETCH_MIN;
  if (m.hi < min) return { from: st.from, to: st.to, why: SHORT };
  const to = Math.min(m.hi, Math.max(min, want));
  return { from: st.from, to, ...(want > m.hi ? { why: whyHi(m) } : want < min && { why: SHORT }) };
}
/** Route r's stretch k moved along the track by `by` studs, as long as it was: held at the track's ends and at the stretches beside it. */
export function dragStretchWhole(r: Pick<DRoute, 'segs' | 'stretches'>, k: number, by: number): StretchPut {
  const st = r.stretches![k], m = room(r, k), len = st.to - st.from, want = st.from + Math.round(by);
  const max = Math.min(m.hi - len, startMost(m.L));
  if (max < m.lo) return { from: st.from, to: st.to, why: want < st.from ? whyLo(m) : whyHi(m) };
  const from = Math.min(max, Math.max(m.lo, want));
  return { from, to: from + len, ...(want < m.lo ? { why: whyLo(m) } : want > max && { why: whyHi(m) }) };
}
/**
 * A new stretch dragged out along route r from s0 to s1 (studs along, either way round): on whole studs, in the
 * room there is where the drag began (between the stretches there are, and the track's ends). problem: none can be
 * there, and why.
 */
export function newStretchAt(r: Pick<DRoute, 'segs' | 'stretches'>, s0: number, s1: number): StretchPut | { problem: string } {
  const st = r.stretches ?? [], L = cutLength(r);
  // (a press within half a stud of a stretch's end is beside it, not on it)
  const inside = st.findIndex((x) => x.from + 0.5 < s0 && s0 < x.to - 0.5);
  if (inside >= 0) return { problem: `Stretch ${inside + 1} is here already: drag its ends, or start beside it` };
  const before = st.filter((x) => x.to <= s0 + 0.5), after = st.filter((x) => x.from >= s0 - 0.5);
  const lo = before.length ? before[before.length - 1].to : 0, hi = after.length ? after[0].from : Math.ceil(L - 1e-9);
  const a = Math.round(Math.min(s0, s1)), b = Math.round(Math.max(s0, s1));
  if (hi - lo < STRETCH_MIN || lo > L - STRETCH_MIN + 1e-9) return { problem: `No room for a stretch here: under ${STRETCH_MIN} studs ${before.length || after.length ? 'beside the stretches there are' : 'of track'}` };
  const from = Math.min(Math.max(a, lo), Math.min(hi, startMost(L))), to = Math.min(Math.max(b, lo), hi);
  const m = { lo, hi, L, ...(before.length && { before: before.length }), ...(after.length && { after: before.length + 1 }) };
  if (to - from < STRETCH_MIN) return { problem: b > hi && after.length ? whyHi(m) : a < lo && before.length ? whyLo(m) : `Drag further along the track: ${SHORT[0].toLowerCase()}${SHORT.slice(1)}` };
  return { from, to, ...(a < lo ? { why: whyLo(m) } : b > hi && { why: whyHi(m) }) };
}
/** Route r's stretches with a new one put in, in order. */
export function withStretch(st: Stretch[] | undefined, from: number, to: number): { list: Stretch[]; k: number } {
  const list = [...(st ?? []), { from, to, own: {} }].sort((a, b) => a.from - b.from);
  return { list, k: list.findIndex((x) => x.from === from && x.to === to) };
}

// ---------- the Expert tools switch ----------
/** What a track has that only the expert tools show: its hand cuts, its own settings, its stretches. */
export interface ByHand { cuts: number; only: boolean; own: number; stretches: number; sleepers: number; shared: number; rails: number }
export function byHand(d: Design, r: DRoute): ByHand {
  const i = d.routes.indexOf(r);
  return { cuts: r.cuts?.length ?? 0, only: r.cutsLocked === true, own: Object.keys(liveOwn(d, r)).length, stretches: r.stretches?.length ?? 0, sleepers: r.sleeperEdits?.length ?? 0, shared: i >= 0 ? sharedOf(d, i).length : 0, rails: railEditCount(r.railEdits) };
}
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/**
 * The line a track's card has while the expert tools are hidden, if the track has anything they'd show ("Has 2 cuts
 * by hand, 1 setting of its own, 1 stretch"): what is in force is never out of sight. Undefined: nothing.
 */
export function byHandNote(d: Design, r: DRoute): string | undefined {
  const h = byHand(d, r);
  const parts = [h.cuts ? `${count(h.cuts, 'cut')} by hand${h.only ? ' (only these)' : ''}` : h.only ? 'no cuts (one part, by hand)' : '',
    h.own ? count(h.own, 'setting of its own', 'settings of its own') : '', h.stretches ? count(h.stretches, 'stretch', 'stretches') : '',
    h.sleepers ? `${count(h.sleepers, 'sleeper')} edited by hand` : '', h.shared ? 'sleepers shared with the track beside' : '', h.rails ? `${count(h.rails, 'rail edit')}` : ''].filter(Boolean);
  return parts.length ? `Has ${parts.join(', ')}` : undefined;
}
/** The same for what belongs to no one track: the design's cut paths. */
export function designByHandNote(d: Design): string | undefined {
  const n = d.expert?.cutPaths?.length ?? 0;
  return n ? `This design has ${count(n, 'cut path')}` : undefined;
}
/**
 * Which tracks have anything by hand (what By hand only leaves undimmed): a track's own (byHand),
 * and what lies between tracks and names it: the trackwork's hand edits on it (points, levers, check rails and
 * flangeway cuts: by the track they're kept on and the tracks they're between), tracks taken apart, tracks meant to run
 * over each other, and the tracks a cut path goes with (pathRoutes: each path's tracks, by index, where the caller has them).
 */
export function handTracks(d: Design, pathRoutes: readonly (readonly number[])[] = []): boolean[] {
  const idx = new Map(d.routes.map((r, i) => [r.name || String(i), i] as const)), out = d.routes.map((r) => byHandNote(d, r) !== undefined);
  const mark = (name: unknown) => { const i = typeof name === 'string' ? idx.get(name) : undefined; if (i !== undefined) out[i] = true; };
  for (const group of Object.values(d.trackwork ?? {})) for (const e of Object.values((group ?? {}) as Record<string, { on?: unknown[]; is?: unknown[] }>)) {
    if (!isEdit(e)) continue;
    mark(e.on?.[0]);
    for (const n of Array.isArray(e.is?.[0]) ? (e.is![0] as unknown[]) : []) mark(n);
  }
  for (const pair of d.expert?.apart ?? []) pair.forEach(mark);
  for (const a of d.expert?.accept ?? []) a.routes.forEach(mark);
  for (const rs of pathRoutes) for (const i of rs) if (out[i] !== undefined) out[i] = true;
  return out;
}
/** A route card's sections that only the expert tools show (cardsections.ts ids). */
export const EXPERT_SECTIONS: readonly string[] = ['bed', 'labels', 'sleepers', 'rails', 'cuts'];

// ---------- the Pick list: what a click on the plan takes ----------
/** What's on the plan to pick, in layers: more come with the later stages (sleepers, rails, ballast). */
export type Layer = 'track' | 'cut' | 'stretch' | 'sleeper' | 'rail' | 'joint' | 'mark' | 'conn' | 'label' | 'ballast' | 'studs';
export const PICKS = [
  { id: 'all', label: 'Everything', tip: 'A click takes whatever is under it: a track, a cut, a stretch, points or a lever' },
  { id: 'track', label: 'Tracks and tables', tip: 'Only tracks, their ends and handles, and tables' },
  { id: 'cut', label: 'Cuts and cut paths', tip: 'Only cuts across a track and cut paths' },
  { id: 'stretch', label: 'Stretches', tip: 'Only stretches with their own settings, on any track' },
  { id: 'sleeper', label: 'Sleepers', tip: 'Only sleepers, on any track on sleepers with gaps: click one to move it, take it out, lengthen or turn it (Everything doesn\'t take them: they lie all along a track)' },
  { id: 'rail', label: 'Rails, one at a time', tip: 'Only rails, on any track: a running rail, one of the pair (drag its round ends to make it longer or shorter, or the rail to slide it; its card cuts a stretch out or deletes it), a gap, a stretch of guard rails, a check rail added by hand (Everything doesn\'t take them: they lie all along a track)' },
  { id: 'joint', label: 'Joints', tip: 'Only the joints between tracks: a click selects one, to take apart or join' },
  { id: 'mark', label: 'Points, levers, check rails', tip: 'Only the trackwork the app works out: points, levers, check rail and flangeway cut ends' },
  { id: 'conn', label: 'Connectors', tip: 'Only end connectors: a track\'s ends and the joints where it\'s cut into parts. Tap one to change its kind (with or without the peg and clip, or a buffer stop); drag a joint along its track; + Joint adds one (Everything doesn\'t take them: they sit on the tracks\' ends)' },
  { id: 'label', label: 'Labels', tip: 'Only the labels engraved under the parts (a flat underside): tap one to change its text or size, drag it to move it; + Label adds one (Everything doesn\'t take them)' },
  { id: 'ballast', label: 'Ballast edges', tip: 'Only the edges of the ballast, each side of a track on ballast: tap one to make it wider or narrower (drag it out or in), on the whole track or over a stretch, or to set its shape at a buffer stop (Everything doesn\'t take them: they lie all along a track)' },
  { id: 'studs', label: 'Stud-off areas', tip: 'Only the areas kept free of studs: the app\'s, where the points\' blades, throw bar and lever move (they stay), and yours: + Studs off adds one, drag it or its corners, on whole studs (Everything doesn\'t take them)' },
] as const;
export type PickId = (typeof PICKS)[number]['id'];
/** Each Pick's chip over the plan (expert tools shown): one short word, the list's tip as its title. */
export const PICK_CHIPS: Record<PickId, string> = { all: 'Everything', track: 'Tracks', cut: 'Cuts', stretch: 'Stretches', sleeper: 'Sleepers', rail: 'Rails', joint: 'Joints', mark: 'Points', conn: 'Connectors', label: 'Labels', ballast: 'Ballast', studs: 'Studs' };
export const isPick = (v: unknown): v is PickId => PICKS.some((p) => p.id === v);
/** The layer an item is in. */
export const layerOf = (kind: ItemKind): Layer => (kind === 'route' || kind === 'table' ? 'track' : kind === 'cutpath' ? 'cut' : kind === 'tw' ? 'mark' : kind === 'run' || kind === 'free' ? 'rail' : kind === 'studsoff' ? 'studs' : kind);
/**
 * May a click take something of this layer? With the expert tools hidden: tracks, the app's trackwork and joints, as
 * ever, and no cut or stretch; with them shown, what the Pick list says.
 */
export const picks = (pick: PickId, layer: Layer, expert: boolean): boolean => (expert ? (pick === 'all' && layer !== 'sleeper' && layer !== 'rail' && layer !== 'conn' && layer !== 'label' && layer !== 'ballast' && layer !== 'studs') || pick === layer : layer === 'track' || layer === 'mark' || layer === 'joint');

/**
 * How near a press must be to a marker on the plan to take it, in screen pixels: `near` for a line (a cut, a path's
 * run, a stretch, a rail edit, a sleeper's side), `point` for a spot (a corner, an end, a joint, points, a lever).
 * A finger gets 22 px (a 44 px target) only while the Pick list is on that marker's own layer: then nothing else
 * is taken anyway. With Everything a finger gets what a mouse does, so a tap beside a marker still takes the track
 * under it.
 */
export const TAP_PX = { near: 8, point: 10, finger: 22 } as const;
export function tapReach(pick: PickId, layer: Layer, finger: boolean): { near: number; point: number } {
  return finger && pick === layer ? { near: TAP_PX.finger, point: TAP_PX.finger } : { near: TAP_PX.near, point: TAP_PX.point };
}

// ---------- several at once ----------
/** Does the line from a to b touch the box x0, y0 to x1, y1 (an end inside it, or the line across one of its sides)? */
function segInBox(a: readonly number[], b: readonly number[], x0: number, y0: number, x1: number, y1: number) {
  const inside = (q: readonly number[]) => q[0] >= x0 && q[0] <= x1 && q[1] >= y0 && q[1] <= y1;
  if (inside(a) || inside(b)) return true;
  const side = (p: readonly number[], q: readonly number[], r: readonly number[]) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  const cross = (c: readonly number[], e: readonly number[]) => side(a, b, c) !== side(a, b, e) && side(c, e, a) !== side(c, e, b);
  const k: [number, number][] = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  return k.some((c, n) => cross(c, k[(n + 1) % 4]));
}
/**
 * The cuts across tracks and the cut paths a box on the plan touches (studs): a cut by its line across its track (as
 * wide as it's drawn), a path by any of its runs. A locked track's cuts aren't taken (they can't be moved or taken out).
 */
export function itemsInBox(d: Design, paths: readonly CutPath[], xa: number, ya: number, xb: number, yb: number): BoxItem[] {
  const x0 = Math.min(xa, xb), x1 = Math.max(xa, xb), y0 = Math.min(ya, yb), y1 = Math.max(ya, yb), out: BoxItem[] = [];
  d.routes.forEach((r, i) => {
    if (!r.cuts?.length || r.locked) return;
    const half = ((r.gaugeStuds ?? d.gaugeStuds) + 4) / 2;
    for (const at of liveCuts(r)) {
      const q = placeAlong(r, at), h = (q.heading * Math.PI) / 180, ax = Math.cos(h) * half, ay = Math.sin(h) * half;
      if (segInBox([q.x - ax, q.y - ay], [q.x + ax, q.y + ay], x0, y0, x1, y1)) out.push({ kind: 'cut', route: i, k: r.cuts.indexOf(at) });
    }
  });
  for (const p of paths) if (p.pts.some((q, k) => k > 0 && segInBox(p.pts[k - 1], q, x0, y0, x1, y1))) out.push({ kind: 'cutpath', id: p.id });
  return out;
}
/**
 * Several cuts across tracks moved together by (dx, dy) studs on the plan: each along its own track, as far as that
 * points along it there, by whole studs (a cut on a track square to the move stays). All of them or none: where one
 * can't go, why. cuts: each track's cuts as they'd be (by its place in the design's list); at: where each of the cuts
 * given comes to, in their order.
 */
export function moveCuts(d: Design, cuts: readonly { route: number; at: number }[], dx: number, dy: number, was: (route: number) => readonly number[] = (i) => d.routes[i]?.cuts ?? []):
  { cuts: Map<number, number[]>; at: number[]; moved: boolean; why?: string } {
  const out = new Map<number, number[]>(), at: number[] = cuts.map((c) => c.at);
  let moved = false;
  for (const i of new Set(cuts.map((c) => c.route))) {
    const r = d.routes[i], mine = cuts.map((c, n) => ({ ...c, n })).filter((c) => c.route === i);
    if (!r) continue;
    const others = was(i).filter((c) => !mine.some((m) => Math.abs(m.at - c) < 1e-6));
    const to = mine.map((m) => { const h = (placeAlong(r, m.at).heading * Math.PI) / 180; return { ...m, s: Math.round(m.at + Math.round(-dx * Math.sin(h) + dy * Math.cos(h))) }; });
    const put = to.map((m) => m.s), none = () => ({ cuts: new Map<number, number[]>(), at: cuts.map((c) => c.at), moved: false });
    for (const m of to) at[m.n] = m.s;
    if (to.every((m) => m.s === m.at)) { out.set(i, [...was(i)]); continue; }
    // (each where it comes to, against the track's cuts that stay and the others where they come to)
    for (const [k, m] of to.entries()) {
      const why = cutProblem(r, m.s, [...others, ...put.filter((_, n) => n !== k)]);
      if (why) return { ...none(), why };
    }
    moved = true;
    out.set(i, cleanCuts([...others, ...put]) ?? []);
  }
  return { cuts: out, at, moved };
}
/** What several selected cuts and cut paths are called together: "3 cuts selected", "2 cut paths selected", "2 cuts and 1 cut path selected". */
export function itemsLabel(items: readonly BoxItem[]): string {
  const c = items.filter((q) => q.kind === 'cut').length, p = items.length - c, n = (k: number, one: string) => `${k} ${one}${k === 1 ? '' : 's'}`;
  return `${[c && n(c, 'cut'), p && n(p, 'cut path')].filter(Boolean).join(' and ')} selected`;
}
