// Undersides on the stud grid, all LEGO's own design: hollow inside an outer
// wall, with anti-stud tubes at the corners between four studs (a stud by an
// edge held between the wall and a tube); a single row of studs in a channel
// with a pin between each two, as a 1 x N plate's. No socket for a stud of
// its own anywhere, square or round. Except the one option asked for that way
// (grip 'cells'): a square cell for each stud, the rest solid, every wall
// joined, so the first layer printed is one web (hollowGrid).
import { poseToWorld, type Route, routeLength, routePose, routeRoll, sleeperLenOf, worldToPose } from '../route/route';
import { clipNear, T, type CS, type Man, type Scad } from './scad';
import { bodyCount } from './kernel';
import { STUD, type Track } from './track';

export const BOTTOM_WALL = 1.39, TUBE_OD = 6.51, TUBE_ID = 4.8, ANTISTUD_FIT = -0.09, POST_D = 3;
/** (mm) A cut part's rim isn't put where it would be thinner than this (edgeGrip). */
const RIM_THIN = 0.2;
/** (mm2) A hair of rim (rimHairs) is smaller than this: a peg's or a socket's is 1 at most. */
const HAIR = 3;
/** How the underside grips the baseplate's studs: tubes along the edges and every 4 studs, a tube at every corner, or a square cell for each stud. */
export type Grip = 'edges' | 'all' | 'cells';
/**
 * (grip 'cells') Each stud's square cell, CELL across, centred on it; a nub in
 * the middle of each side NUB_W wide, its face NUB_FACE from the stud's
 * centre at an anti-stud fit of NUB_FIT (the reference part's; more fit, further
 * out, a looser grip, by half the fit each side, as the tubes); the walls between two cells 8 - CELL thick. A wall left
 * thinner than CELL_WALL beside a cell is taken out with it, and a stub of
 * wall on its own smaller than CELL_STUB mm2 (thinBeside).
 */
export const CELL = 5.6, NUB_W = 0.8, NUB_FACE = 2.5, NUB_FIT = 0.06, CELL_WALL = 0.8, CELL_STUB = 20;

/** (grip 'cells') A stud's cell, in plan: at the origin, square to x and y (cellGrid). */
export function cellShape(s: Scad, fit: number): CS {
  const W = s.w, h = CELL / 2, face = NUB_FACE + (fit - NUB_FIT) / 2, sq = W.CrossSection.square([CELL, CELL], true);
  if (face >= h - 0.01) return sq;
  const nub = W.CrossSection.square([h + 0.1 - face, NUB_W]).translate([face, -NUB_W / 2]);
  return sq.subtract(W.CrossSection.union([0, 90, 180, 270].map((a) => nub.rotate(a))));
}

/**
 * (grip 'cells') The cells under a piece: one at every stud of the grid (at
 * wd(4 + 8i, 4 + 8j), i0..i1 and j0..j1) that any of foot (all the piece has
 * down at the studs' height) is over, the rest left solid. A cell that isn't
 * wholly under the piece is open to the outside (it's cut all the same), so
 * the piece still goes down over its stud; a bit of wall left thinner than
 * CELL_WALL beside one is taken out with it. skip: a stud that has its own
 * (an end connector's channel); open: hollow too (an end connector off the
 * grid); keep: solid but for the studs' own round room (round that end
 * connector's peg and clip). In plan, to cut the hollow's depth.
 */
export function cellGrid(s: Scad, t: Track, foot: CS, wd: (lx: number, ly: number) => [number, number], i0: number, i1: number, j0: number, j1: number,
  skip?: (q: [number, number]) => boolean, open?: CS, keep?: CS): CS {
  const W = s.w, fb = foot.bounds(), nearFoot = clipNear(W, foot, 4), m = CELL;
  // (open: hollow as well, the cells in it all one hollow: an end connector off the grid, its strip solid only round its
  // peg and clip, as the tubes' underside has it (cells at an angle across it left a row of jagged teeth). Its edge is the
  // piece's edge, for the walls left thin)
  const solid = open && !open.isEmpty() ? foot.subtract(open) : foot, nearSolid = solid === foot ? nearFoot : clipNear(W, solid, 4);
  const o0 = wd(0, 0), o1 = wd(1, 0), turn = (Math.atan2(o1[1] - o0[1], o1[0] - o0[0]) * 180) / Math.PI;
  const cell = cellShape(s, t.o.antistudFit ?? ANTISTUD_FIT).rotate(turn), cells: CS[] = [], edge: [number, number][] = [];
  const reach = W.CrossSection.square([CELL + 2 * CELL_WALL, CELL + 2 * CELL_WALL], true).rotate(turn);
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
    const q = wd(4 + i * STUD, 4 + j * STUD);
    if (q[0] < fb.min[0] - m || q[0] > fb.max[0] + m || q[1] < fb.min[1] - m || q[1] > fb.max[1] + m || skip?.(q)) continue;
    const c = cell.translate(q), near = nearFoot(q);
    if (c.intersect(near).area() < 0.01) continue;
    cells.push(c);
    // (by the piece's edge, a wall's width from it or less: where a wall can be left thin)
    if (reach.translate(q).subtract(nearSolid(q)).area() > 0.01) edge.push(q);
  }
  if (!cells.length) return open && !open.isEmpty() ? open : foot.subtract(foot);
  // (keep: what stays solid round an end connector's peg and clip: only a stud's own round room cut out of it, as the
  // tubes' underside has it, and nothing taken out with the cells there)
  let cut = W.CrossSection.union(solid === foot ? cells : [...cells, open!]);
  if (keep && !keep.isEmpty()) {
    const studR = t.o.studD / 2 + 0.1, kb = keep.bounds(), bites: CS[] = [];
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const q = wd(4 + i * STUD, 4 + j * STUD);
      if (q[0] < kb.min[0] - studR || q[0] > kb.max[0] + studR || q[1] < kb.min[1] - studR || q[1] > kb.max[1] + studR) continue;
      const c = W.CrossSection.circle(studR, 24).rotate(turn + 7.5).translate(q);
      if (!c.intersect(keep).isEmpty() && !skip?.(q)) bites.push(c);
    }
    cut = W.CrossSection.union([cut.subtract(keep), ...(bites.length ? [W.CrossSection.union(bites).intersect(keep)] : [])]);
  }
  const thin = thinBeside(s, foot.subtract(cut), cut, edge, turn).map((c) => (keep && !keep.isEmpty() ? c.subtract(keep) : c));
  return thin.length ? W.CrossSection.union([cut, ...thin]) : cut;
}

/**
 * (grip 'cells') The bits of left (what's solid at the cells' height) to take out with the cells (cut) round each of
 * the cells at at (by the piece's edge: inside, the walls are all 8 - CELL thick): what's thinner than CELL_WALL, and
 * a stub of wall standing on its own (less than CELL_STUB in plan, joined to nothing else down there: a bit of a rail's
 * foot between two cells, a corner of a cell the edge cut off). Looked for a little round each cell in turn (the whole
 * of a big piece's underside at once, a few thousand cells, was more than the kernel could work: it crashed).
 * turn: the grid's angle.
 */
export function thinBeside(s: Scad, left: CS, cut: CS, at: [number, number][], turn: number): CS[] {
  if (left.isEmpty() || !at.length) return [];
  const W = s.w, nearLeft = clipNear(W, left, 12), nearCut = clipNear(W, cut, 12), out: CS[] = [];
  // (the window: 10 mm each way, its edges in the next cells' hollows (5.2 to 10.8 from the stud), so they cut no wall
  // thin; a bit of wall that doesn't reach them is all there is of it)
  const half = 10, win = W.CrossSection.square([2 * half, 2 * half], true).rotate(turn), inner = W.CrossSection.square([2 * half - 0.2, 2 * half - 0.2], true).rotate(turn);
  for (const q of at) {
    const L = nearLeft(q).intersect(win.translate(q));
    if (L.isEmpty()) continue;
    const near = nearCut(q).offset(0.05, 'Miter', 4), touches = (c: CS) => !c.intersect(near).isEmpty();
    // (what's thick enough grown a hair first: else its edges, where it's all of L, left hairlines of no width in thin,
    // and taking those out left sheets of no thickness standing loose. And each bit taken a hair bigger, so none of it stays)
    const thin = L.subtract(L.offset(-CELL_WALL / 2, 'Miter', 4).offset(CELL_WALL / 2 + 0.01, 'Miter', 4));
    const gone = thin.isEmpty() ? [] : thin.decompose().filter((c) => c.area() > 1e-5 && touches(c));
    const rest = gone.length ? L.subtract(W.CrossSection.union(gone).offset(0.02, 'Miter', 4)) : L, inWin = inner.translate(q);
    for (const c of rest.decompose()) if (c.area() < CELL_STUB && touches(c) && c.subtract(inWin).isEmpty()) gone.push(c);
    out.push(...gone.map((c) => c.offset(0.02, 'Miter', 4)));
  }
  return out;
}

/**
 * A single row of studs' underside, as a 1 x N plate's: in the row's own frame
 * (the studs on y = 0 at lo + 4 + 8k), a channel along the row as wide as a
 * stud and its fit, each stud held between its walls, with a pin between each
 * two studs, the channel stopping a wall short of the row's ends. In plan, to
 * cut cavH deep from the bottom.
 */
export function rowUnderside(s: Scad, t: Track, lo: number, hi: number, keep: CS[] = []): CS {
  const W = s.w, pinD = STUD - t.o.studD - (t.o.antistudFit ?? ANTISTUD_FIT);
  const ch = W.CrossSection.square([hi - lo - 2 * BOTTOM_WALL, t.c.rowW]).translate([lo + BOTTOM_WALL, -t.c.rowW / 2]);
  const pins: CS[] = [];
  for (let x = lo + STUD; x <= hi - STUD + 1e-9; x += STUD) pins.push(W.CrossSection.circle(pinD / 2, 24).translate([x, 0]));
  return pins.length || keep.length ? ch.subtract(W.CrossSection.union([...pins, ...keep])) : ch;
}

/**
 * What stays solid under an end connector, in its own frame (fullEndpoint's:
 * its row of studs on y = 0 at 4 + 8k across, the end at y = -4): round the
 * peg (its neck and the dovetail it stands in) and the C-clip's socket, so
 * they keep their walls, less room for the studs beside them. row: the
 * studs' places, if not this end's own row (a short piece's one row, in its
 * middle: crossing.ts).
 */
export function connectorKeep(s: Scad, t: Track, row?: [number, number][]): CS[] {
  const W = s.w, c = t.c, studR = c.rowW / 2;
  if (!c.hasCoupler) return [];
  const all = row?.length ? W.CrossSection.union(row.map((q) => W.CrossSection.circle(studR, 24).translate(q))) : undefined;
  const studs = (x: number) => all ?? W.CrossSection.union([-4, 4].map((d) => W.CrossSection.circle(studR, 24).translate([x + d, 0])));
  return [
    // (the peg's side: its dovetail and neck to 3.6 in from the end, less room for the studs beside it)
    W.CrossSection.square([10.2, 3.6]).translate([-c.couplerX - 5.1, -4]).subtract(studs(-c.couplerX)),
    // (the clip's: its socket's wall)
    W.CrossSection.circle(3.0, 32).translate([c.couplerX, -4]).subtract(studs(c.couplerX)),
  ];
}

/** An end connector's underside (rowUnderside, solid round its peg and clip: connectorKeep), in the connector's frame. */
export function connectorUnderside(s: Scad, t: Track): CS {
  return rowUnderside(s, t, -t.c.sleeperLen / 2, t.c.sleeperLen / 2, connectorKeep(s, t));
}

/**
 * A sleeper's underside, as LEGO track's, in the sleeper's own frame (along
 * x from lo to hi, n studs wide across y about 0, its studs at lo + 4 + 8k):
 * two studs wide or more, hollow inside its wall with a row of anti-stud
 * tubes down the middle of each two rows of studs; one stud wide, a 1 x N
 * plate's channel and pins (rowUnderside). cut: the hollow, in plan (the
 * tubes left standing in it); grips: the tubes' centres.
 */
export function sleeperUnderside(s: Scad, t: Track, lo: number, hi: number, n: number): { cut: CS; grips: [number, number][] } {
  const W = s.w, fit = t.o.antistudFit ?? ANTISTUD_FIT;
  if (n < 2) return { cut: rowUnderside(s, t, lo, hi), grips: [] };
  const ha = (n * STUD) / 2 - BOTTOM_WALL, grips: [number, number][] = [];
  for (let k = 0; k <= n - 2; k++) for (let x = lo + STUD; x <= hi - STUD + 1e-9; x += STUD) grips.push([x, (k - (n - 2) / 2) * STUD]);
  const box = W.CrossSection.square([hi - lo - 2 * BOTTOM_WALL, 2 * ha]).translate([lo + BOTTOM_WALL, -ha]);
  const tube = W.CrossSection.circle((TUBE_OD - fit) / 2, 24).subtract(W.CrossSection.circle((TUBE_ID + fit) / 2, 24));
  return { cut: grips.length ? box.subtract(W.CrossSection.union(grips.map((q) => tube.translate(q)))) : box, grips };
}

/**
 * A hollow underside on the stud grid: cav is the hollow (inside its wall),
 * studs at wd(4 + 8i, 4 + 8j). 'edges': anti-stud tubes where a stud next to
 * the corner isn't wholly in the hollow (along its edges) and every 4 studs
 * inside, thin posts elsewhere (they hold the roof up without touching the
 * studs); 'all': a tube at every corner, as a LEGO plate (holds harder). A
 * stud that isn't wholly in the hollow (the wall runs across it: an edge at
 * an angle to the grid) has the wall cut away where it stands, no more: the
 * piece still goes down over it, and nothing is made to hold it. foot: all
 * the piece has down at the studs' height, in plan (the hollow's outline, a
 * rail's foot between sleepers; else the hollow and its wall); ok: is a tube or
 * post to be kept (whole, clear of the piece's other cuts). cut: what to take
 * out; tubes: the tubes and posts (in the hollow); grips: the tubes' centres.
 */
export function hollowGrid(s: Scad, t: Track, cav: CS, wd: (lx: number, ly: number) => [number, number], i0: number, i1: number, j0: number, j1: number,
  grip: Grip, x: { open?: CS; keep?: CS; foot?: CS; ok?: (cs: CS) => boolean; skip?: (q: [number, number]) => boolean; stubs?: boolean; bare?: boolean } = {}): { cut: CS; tubes?: CS; grips: [number, number][] } {
  const W = s.w, studR = t.o.studD / 2 + 0.1;
  // (no hollow at all: nothing, unless asked (bare: a piece that's all end connector, its channel cut apart:
  // the wall still cut away where a stud stands in it))
  // (square cells instead: one for each stud under the piece, the rest solid (cellGrid); no tubes, posts nor bites)
  if (grip === 'cells') return { cut: cellGrid(s, t, x.foot ?? cav.offset(BOTTOM_WALL, 'Miter', 4), wd, i0, i1, j0, j1, x.skip, x.open, x.keep), grips: [] };
  if (cav.isEmpty() && !x.bare) return { cut: cav, grips: [] };
  const deepC = new Map<string, boolean>(), nearCav = clipNear(W, cav, 4), cb = cav.bounds();
  const foot = x.foot ?? cav.offset(BOTTOM_WALL, 'Miter', 4), nearFoot = clipNear(W, foot, 4);
  const fb = foot.bounds();
  const inBox = (q: [number, number], m: number, b = cb) => q[0] > b.min[0] - m && q[0] < b.max[0] + m && q[1] > b.min[1] - m && q[1] < b.max[1] + m;
  const deep = (i: number, j: number) => {
    const k = `${i},${j}`;
    let v = deepC.get(k);
    if (v === undefined) { const q = wd(4 + i * STUD, 4 + j * STUD); v = inBox(q, -studR) && W.CrossSection.circle(studR, 12).translate(q).subtract(nearCav(q)).area() < 0.01; deepC.set(k, v); }
    return v;
  };
  const fit = t.o.antistudFit ?? ANTISTUD_FIT;
  const tubeCS = (q: [number, number]) => W.CrossSection.circle((TUBE_OD - fit) / 2, 24).subtract(W.CrossSection.circle((TUBE_ID + fit) / 2, 24)).translate(q);
  const bites: CS[] = [], shapes: CS[] = [], grips: [number, number][] = [];
  const o0 = wd(0, 0), o1 = wd(1, 0), gridTurn = (Math.atan2(o1[1] - o0[1], o1[0] - o0[0]) * 180) / Math.PI;
  const mod4 = (n: number) => ((n % 4) + 4) % 4, full = Math.PI * studR * studR * 0.97;
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
    const sp = wd(4 + i * STUD, 4 + j * STUD), cn = wd(8 + i * STUD, 8 + j * STUD);
    if (!inBox(sp, studR + 8, fb)) continue;
    if (!deep(i, j) && inBox(sp, studR, fb) && !nearFoot(sp).isEmpty() && !x.skip?.(sp)) {
      // (the wall across this stud: cut away where the stud stands, a flat of its circle to the grid's lines as edgeGrip's.
      // Not where it's wholly under what stays solid, clear of the hollow: nothing is cut for a stud there)
      const c = W.CrossSection.circle(studR, 24).rotate(gridTurn + 7.5).translate(sp), inFoot = c.intersect(nearFoot(sp)).area();
      if (inFoot > 0.01 && !(inFoot > full && c.intersect(nearCav(sp)).area() < 0.01)) bites.push(c);
    }
    if (!(deep(i, j) && deep(i + 1, j) && deep(i, j + 1) && deep(i + 1, j + 1))) {
      // (a stud beside this corner isn't wholly in the hollow, the wall across it: a tube all the same where it stands
      // wholly in the hollow, a little clear of the wall, to grip the studs that are there (a sleeper at an angle to the
      // grid has no four studs wholly in it anywhere, and gripped nothing); else a thin post where that fits, to hold
      // the roof up for printing. Between the studs' places, it touches none)
      if (inBox(cn, -POST_D) && !nearCav(cn).isEmpty()) {
        const fits = (r: number) => W.CrossSection.circle(r, 24).translate(cn).subtract(nearCav(cn)).area() < 0.01;
        const tube = fits((TUBE_OD - fit) / 2 + 0.2), cs = tube ? tubeCS(cn) : fits(POST_D / 2 + 0.4) ? W.CrossSection.circle(POST_D / 2, 24).translate(cn) : undefined;
        if (cs && (!x.ok || x.ok(cs))) { shapes.push(cs); if (tube) grips.push(cn); }
        else if (cs && tube) { const post = W.CrossSection.circle(POST_D / 2, 24).translate(cn); if (x.ok!(post)) shapes.push(post); }
      }
      continue;
    }
    let edge = grip === 'all';
    for (let a = -1; a <= 2 && !edge; a++) for (let b = -1; b <= 2 && !edge; b++)
      if ((a < 0 || a > 1 || b < 0 || b > 1) && !deep(i + a, j + b)) edge = true;
    let tube = edge || (mod4(i) === 0 && mod4(j) === 0), cs = tube ? tubeCS(cn) : W.CrossSection.circle(POST_D / 2, 24).translate(cn);
    // (where a tube can't stand whole, a thin post if that can: it holds the roof up there, for printing)
    if (tube && x.ok && !x.ok(cs)) { tube = false; cs = W.CrossSection.circle(POST_D / 2, 24).translate(cn); }
    if (x.ok && !x.ok(cs)) continue;
    shapes.push(cs);
    if (tube) grips.push(cn);
  }
  let cut = cav;
  if (bites.length) {
    const bite = W.CrossSection.union(bites);
    cut = W.CrossSection.union([cav, bite]);
    // (stubs: and a stub of wall left between two of them, or between one and the hollow, taken out with them: a few mm
    // of wall on its own, loose where there's little over it (the low end of a banked sleeper, 1 mm thick))
    if (x.stubs) {
      const near = bite.offset(0.05, 'Miter', 4), stubs = foot.subtract(cut).decompose().filter((c) => c.area() < 8 && !c.intersect(near).isEmpty());
      if (stubs.length) cut = W.CrossSection.union([cut, ...stubs]);
    }
  }
  return { cut, tubes: shapes.length ? W.CrossSection.union(shapes).intersect(cav) : undefined, grips };
}

/** The bits of a rim (in plan) thinner than RIM_THIN, each on its own: beside a peg or in a clip's socket, some 1 mm2 each (a corner's tip is under 0.05). */
function rimHairs(rim: CS): CS[] {
  const thick = (c: CS) => c.offset(-RIM_THIN / 2, 'Miter', 4), of = (c: CS) => { const t = thick(c); return { t, left: t.isEmpty() ? c : c.subtract(t.offset(RIM_THIN / 2 + 0.002, 'Miter', 4)) }; };
  // (a spike of no area in the outline, and it grows smaller to nothing at all, the whole rim taken for a hair: the spike
  // out first. And only what is as thin and as small as a hair taken)
  let q = of(rim);
  if (q.t.area() < rim.area() / 2) q = of(rim.simplify(1e-6));
  return q.left.decompose().filter((c) => c.area() > 0.05 && c.area() < HAIR && thick(c).isEmpty());
}

/** (mm) How far past a track's end its peg, clip and rail ends reach, and a little on. */
const PAST_END = 8;
/**
 * The plan just past each banked end of the routes, where its peg, clip and rail ends reach into the next piece: tilted
 * with the track, they're off the baseplate, so the part looked hollow under them and got its rim there, down to the
 * baseplate in the next piece's bed (6 to 15 mm3 in both parts). Not at an end another of the routes runs on from.
 */
function pastBankedEnds(s: Scad, routes: Route[], sleeperLen: number): CS | undefined {
  const ends = routes.flatMap((rt, i) => [0, routeLength(rt)].map((at) => ({ i, at, P: routePose(rt, at), roll: routeRoll(rt, at), w: sleeperLenOf(rt, sleeperLen) })));
  const past = ends.filter((e) => Math.abs(e.roll) > 1e-9 && !ends.some((f) => f.i !== e.i && Math.hypot(f.P[0] - e.P[0], f.P[1] - e.P[1]) < 0.01))
    .map(({ at, P, w }) => s.w.CrossSection.square([w + STUD, PAST_END]).translate([-(w + STUD) / 2, at ? 0 : -PAST_END]).rotate(P[2]).translate([P[0], P[1]]));
  return past.length ? s.w.CrossSection.union(past) : undefined;
}

/**
 * Grip along a cut part's edges: where a piece was cut (for the bed or the
 * baseplates), its new edges had neither the rim nor the anti-stud tubes the
 * piece's own edges have, so the part sat loose on the plate. Adds the rim
 * round the whole of the part's outline (under its roof) and a tube at each
 * stud corner a stud in from it, wherever the part is hollow there. gp: the
 * stud grid (studs at 4 + 8k in its frame); bottom: the underside's z; routes:
 * the part's (no rim past a banked end of one: pastBankedEnds).
 */
export function edgeGrip(s: Scad, t: Track, part: Man, gp: [number, number, number], bottom: number, grip?: Grip, routes: Route[] = []): Man {
  const W = s.w, cavH = t.o.studH + 0.2;
  if (grip === 'cells') return cellEdges(s, t, part, gp, bottom);
  // (the underside's height itself, not that and a rounding: the rim and the tubes end on the hollow's roof, and are one
  // with the part only where the two heights are the very same number. Worked out from the part's box, it came out
  // 1e-15 mm low on one design, and all 110 tubes of a section were loose rings, tried on every part beside it till the
  // kernel ran out of memory (build.ts rehome))
  bottom = Math.round(bottom * 1e4) / 1e4;
  const roof = part.slice(bottom + cavH + 0.3), mid = part.slice(bottom + cavH / 2);
  if (roof.area() < 1) return part;
  const inner = roof.offset(-BOTTOM_WALL, 'Miter', 1000);
  // (the rim, only where it's hollow now; and 0.01 on into the walls it meets: ending exactly on a wall's face, the two
  // only touched there, along a line up the part's side: an edge of four triangles in the file, which a mesh read back
  // in can join wrongly (switch/base.ts's slider groove had the same). No further: round a clip's socket, wider at the
  // bottom than where the walls are looked at, it's that much more in the socket (0.05 put 0.1 mm3 more in the peg))
  // (an outline with a spike of no area in it grew to a NEGATIVE area by that offset, and the rim came out empty: a cut
  // part of the X yard (track3) and of two-crossovers-plates (track9) had no rim at all, their twins theirs. Grown
  // smaller than it was: the spike taken out first)
  // (nor a hairline of it round a cut's peg or in its clip's socket: the peg widens upward and the socket narrows, 0.08 mm
  // from half way up the hollow to over it, and the rim, the outline over the hollow drawn down, took both tapers away
  // there: 2.8 to 3 mm3 of the peg in its clip, twice an ordinary track end's)
  const past = pastBankedEnds(s, routes, t.c.sleeperLen), band = roof.subtract(past ? inner.add(past) : inner), open0 = band.subtract(mid), hairs = rimHairs(open0);
  const open = hairs.length ? open0.subtract(W.CrossSection.union(hairs.map((c) => c.offset(0.005, 'Miter', 4)))) : open0, grown = open.offset(0.01, 'Miter', 4);
  const rim = (grown.area() < open.area() ? open.simplify(1e-6).offset(0.01, 'Miter', 4) : grown).intersect(band);
  const bb = roof.bounds();
  const toG = (x: number, y: number) => worldToPose(gp, [x, y]).map((v) => v / STUD);
  const cs = [toG(bb.min[0], bb.min[1]), toG(bb.max[0], bb.min[1]), toG(bb.min[0], bb.max[1]), toG(bb.max[0], bb.max[1])];
  const i0 = Math.floor(Math.min(...cs.map((q) => q[0]))) - 1, i1 = Math.ceil(Math.max(...cs.map((q) => q[0]))) + 1;
  const j0 = Math.floor(Math.min(...cs.map((q) => q[1]))) - 1, j1 = Math.ceil(Math.max(...cs.map((q) => q[1]))) + 1;
  const rings: CS[] = [], bores: CS[] = [];
  // (each test against the outlines near the spot only: clipNear)
  const nearInner = clipNear(W, inner, 4), nearRoof = clipNear(W, roof, 10.5), nearMid = clipNear(W, mid, 4);
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
    const q = poseToWorld(gp, [i * STUD, j * STUD]);
    // (a stud in from the edge: the tube under the roof and clear of the rim, but within 10 mm of the outline)
    if (q[0] < bb.min[0] - 10 || q[0] > bb.max[0] + 10 || q[1] < bb.min[1] - 10 || q[1] > bb.max[1] + 10) continue; // (nowhere near it: the first test fails)
    if (W.CrossSection.circle(TUBE_OD / 2 + 0.2, 24).translate(q).subtract(nearInner(q)).area() > 0.01) continue;
    if (W.CrossSection.circle(10, 24).translate(q).subtract(nearRoof(q)).area() < 0.01) continue;
    // (and where it's hollow: not in a pocket, nor on a tube or post already there)
    const ring = W.CrossSection.circle((TUBE_OD - (t.o.antistudFit ?? ANTISTUD_FIT)) / 2, 24).subtract(W.CrossSection.circle((TUBE_ID + (t.o.antistudFit ?? ANTISTUD_FIT)) / 2, 24)).translate(q);
    if (ring.intersect(nearMid(q)).area() > 0.5) continue;
    rings.push(ring);
    // (a thin post already there, inside where the tube goes: taken out, or it'd stand in the tube where the stud goes)
    const bore = W.CrossSection.circle((TUBE_ID + (t.o.antistudFit ?? ANTISTUD_FIT)) / 2, 24).translate(q);
    if (bore.intersect(nearMid(q)).area() > 0.05) bores.push(bore);
  }
  // (the rim clear of the baseplate's studs: a cut's edge can run anywhere across the grid, a stud half under it)
  // (each stud's circle turned half a facet, a flat side to the grid's lines: with a corner on them, the circles of the
  // row of studs next to a cut on a stud line just touched what's 2.5 from them, along a line from the bottom up)
  // (a hair bigger than the circle the piece's own underside cuts out of a wall where a stud stands across it (hollowGrid):
  // the same size, the rim put back there left a sliver thinner than paper along the circle)
  const studs: CS[] = [];
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
    const q = poseToWorld(gp, [4 + i * STUD, 4 + j * STUD]);
    if (q[0] > bb.min[0] - 4 && q[0] < bb.max[0] + 4 && q[1] > bb.min[1] - 4 && q[1] < bb.max[1] + 4) studs.push(W.CrossSection.circle(t.o.studD / 2 + 0.11, 24).rotate(gp[2] + 7.5).translate(q));
  }
  const rimClear = studs.length ? rim.subtract(W.CrossSection.union(studs)) : rim;
  const adds = (up: number) => [rimClear.area() > 0.5 ? T(s.extrude(rimClear, cavH + up), [0, 0, bottom]) : undefined, rings.length ? T(s.extrude(W.CrossSection.union(rings), cavH + up), [0, 0, bottom]) : undefined].filter((m): m is Man => !!m);
  const joined = (up: number) => { const add = adds(up); return add.length ? s.union([part, ...add]) : part; };
  // (ending on the roof's own height, the rim and the tubes are one with it only where the two are the same to the last
  // digit. A rounding off it, less than a mesh can show, each was a loose ring, and left out as a bit no part takes: on
  // ballast 'Double turnout R56 and R40, left' had lost 52 of its 856 tubes so, along the cut edges of four parts. Where any is loose, all
  // of them a hair on into the roof, which is over every one: the same shape. On ballast; without, as it was)
  let out = joined(0);
  if (bottom < -1 && out !== part && bodyCount(out) > bodyCount(part)) out = joined(0.02);
  return bores.length ? s.difference(out, [T(s.extrude(W.CrossSection.union(bores), cavH + 0.01), [0, 0, bottom - 0.01])]) : out;
}

/**
 * (grip 'cells') A cut part's edges: its cells were cut with the piece, the
 * ones the cut runs across open to the outside already; what the cut left
 * beside one thinner than CELL_WALL taken out with it (thinBeside), to the
 * cells' height. gp: the stud grid; bottom: the underside's z (a hair above).
 */
export function cellEdges(s: Scad, t: Track, part: Man, gp: [number, number, number], bottom: number): Man {
  const W = s.w, cavH = t.o.studH + 0.2, z0 = bottom - 0.02, mid = part.slice(z0 + cavH / 2);
  if (mid.isEmpty()) return part;
  const bb = mid.bounds(), toG = (x: number, y: number) => worldToPose(gp, [x, y]).map((v) => v / STUD);
  const cs = [toG(bb.min[0], bb.min[1]), toG(bb.max[0], bb.min[1]), toG(bb.min[0], bb.max[1]), toG(bb.max[0], bb.max[1])];
  const i0 = Math.floor(Math.min(...cs.map((q) => q[0]))) - 1, i1 = Math.ceil(Math.max(...cs.map((q) => q[0]))) + 1;
  const j0 = Math.floor(Math.min(...cs.map((q) => q[1]))) - 1, j1 = Math.ceil(Math.max(...cs.map((q) => q[1]))) + 1;
  // (the cells, where they are; the ones by the part's edge, under its roof, its outline)
  const roof = part.slice(z0 + cavH + 0.3), nearRoof = clipNear(W, roof, 8), nearMid = clipNear(W, mid, 8);
  const cell = cellShape(s, t.o.antistudFit ?? ANTISTUD_FIT).rotate(gp[2]), cells: CS[] = [], edge: [number, number][] = [];
  const reach = W.CrossSection.square([CELL + 2 * CELL_WALL, CELL + 2 * CELL_WALL], true).rotate(gp[2]);
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
    const q = poseToWorld(gp, [4 + i * STUD, 4 + j * STUD]) as [number, number];
    if (q[0] < bb.min[0] - CELL || q[0] > bb.max[0] + CELL || q[1] < bb.min[1] - CELL || q[1] > bb.max[1] + CELL) continue;
    const c = cell.translate(q), r = nearRoof(q), under = c.intersect(r);
    // (and hollow, all of it: a cell, not an end connector's channel, where its pins stand)
    if (under.area() < 0.01 || under.intersect(nearMid(q)).area() > 0.05) continue;
    cells.push(c);
    if (reach.translate(q).subtract(r).area() > 0.01) edge.push(q);
  }
  if (!cells.length) return part;
  // (inside the part: under its roof, not what's outside it past its edge (a support standing there is thin, and stays))
  const open = W.CrossSection.union(cells).intersect(roof).subtract(mid);
  if (open.isEmpty()) return part;
  const thin = thinBeside(s, mid, open, edge, gp[2]);
  return thin.length ? s.difference(part, [T(s.extrude(W.CrossSection.union(thin), cavH + 0.02), [0, 0, z0 - 0.02])]) : part;
}
