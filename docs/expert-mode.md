# Expert mode: design and stages

Status: design agreed with nobody yet (S1, S1b, S2, S3, S4, S5a, S5b, S5c and the editor's side of section 5 are built as section 11 says); decisions are taken here so work doesn't wait (the list for Aaron is in
section 10). What is built is in section 11 (State), kept current.

What was asked for, in short: the drawing mode of today stays as the simple mode; an expert can place and edit every
feature on its own (rails, sleepers, ballast, guard rails, points), define his own cuts, give a part its own settings
over the design's, split dual gauge into its gauges, and so recreate every vendor part exactly. Joined tracks should
stay joined when one is moved.

## 1. The model

**Simple mode is unchanged.** Routes in, the automatic result out. A design with no overrides builds exactly what it
builds today, byte for byte (tested, section 8).

**Expert mode is overrides on top of the automatic result.** Nothing is drawn from nothing: every expert edit says
"here, not what the app worked out, but this". Each override

- is attached to a place: a route (by name, the id routes already have: kits, hand edits and tests go by it), and where
  it matters a position along it in studs from the route's start, or a from–to stretch;
- has the automatic result as its absence: deleting the override is "reset to automatic";
- follows the track when it is moved, turned, mirrored, turned end for end, split, joined or reshaped (section 5);
- is plain data in the design file. Version stays 1: every new field is optional, old files read unchanged, and
  readDesign drops what is malformed and clamps the rest (limits.ts), as for every other field.

**Where overrides are stored: on what they belong to.**

| belongs to | stored | examples |
|---|---|---|
| one route | fields of `DRoute` | `own` (its settings), `stretches`, `cuts`, `cutsLocked`, later `sleeperEdits`, `railEdits` |
| a points set, frog, check rail, lever | `Design.trackwork` (exists), keyed by place, with its `on` anchor and `is` ident | toe moved, blade length, lever side, check rail ends |
| two or more routes | `Design.expert` | `cutPaths` (cuts along or between tracks), `apart` (connections taken apart), `shared` (sleepers shared across tracks) |

Route-owned data on the route itself is the decision that keeps the editor small: move, turn, mirror, copy, paste,
duplicate, delete, lock, My templates and undo already carry a route's fields; only the four operations that change
what "studs from the start" means need code (turn end for end, split, join, reshape), and they are four functions in
one file (`src/app/routecuts.ts` for cuts; the same pattern for stretches). Things between routes cannot live on one
route, so they go in `Design.expert` with route names and are followed the way trackwork edits are (twfollow.ts: an
anchor `[route, from 's'|'e', along, right]` plus an ident `[routes, side, nth, of]`; that file is generalised, not
copied: `Kind` gains the new kinds).

**The unit of an override**, smallest that makes a printable difference:

1. a route (`DRoute.own`): everything on this track;
2. a stretch of a route (`DRoute.stretches[] = { from, to, own }`, whole studs from the start): this part of it;
3. a single feature (this points set, this frog, this check rail, this sleeper, this cut).

**Composition: one function, pure.** `src/app/overrides.ts`:

```ts
/** The settings in force at a place: the defaults, the design's over them, the route's own, the stretch's, the feature's. */
resolveOptions(d: Design, route: number, at?: number, feature?: Partial<PieceOptions>): PieceOptions
/** Where each value in force comes from, for the card: 'default' | 'design' | 'route' | 'stretch' | 'feature'. */
sourceOf(d: Design, route: number, key: keyof PieceOptions, at?: number): Source
```

Order, weakest first: `OPTION_DEFAULTS` → `design.options` → `route.own` → the stretch covering `at` (stretches don't
overlap: readDesign trims a later one that does) → the feature's own. Only keys in `ROUTE_KEYS` may be overridden
below the design (section 2); a key not in it found in a file is dropped by readDesign. Printer, cutting, joints,
fits and bought-or-printed stay design-wide: mating parts and the printer must agree.

**The build with overrides: build groups.** Every setting is read once per build today (`o`), and `settingsKey`
prefixes every cache key. Rather than thread a per-route `o` through 2,300 lines that a geometry agent is working in,
the build is run once per **group of routes that resolve to the same settings**, exactly as a test-print kit's
coupons are (`buildKit`: each coupon's routes as a design of their own, the design's settings with the coupon's over
them). `buildAll` gains one early branch: no overrides → the code path of today (so identical output is by
construction); else `buildGroups`:

- a stretch is a route of its own for the build (the route cut at the stretch's ends with `cutSegs`; the cut is an
  ordinary track end, as between two track pieces: ballast to sleepers is a part boundary anyway);
- routes whose track is one piece of trackwork (they share points or a crossing, or their bases overlap side by side)
  must be in one group: a switch can't be half on ballast. Where they resolve differently the group takes the
  settings of its first route in the list that has any, and a warning says so by name ("T2 and T5 are one part: both
  take T2's Ballast");
- each group is `buildAll` of a sub-design, so `settingsKey` is the group's own: the cache stays correct, and it is
  per piece: changing one route's override rebuilds that group's pieces only; every other group's keys are what they
  were. Groups' pieces are named on from each other (`uniqueNames`), overlays merged (as the kit's).

Cost: tracks in different groups are not checked against each other for "run over each other" (groups that overlap
were merged, so only tracks that merely pass near are missed: acceptable, noted in the help).

## 2. The layers, and what can be overridden in each

For each: what the build does today, what an expert may change, what stays forbidden and how it is said. "Stage"
says when (section 9).

| layer | automatic today | expert may | forbidden, and the words |
|---|---|---|---|
| **Settings** (S1) | one set for the design | `ROUTE_KEYS` per route and per stretch: `ballast`, `bottomStyle`, `sleepers`, `sleeperWidthStuds`, `sleeperGapStuds`, `curveStuds`, `undersideGrid`, `grip`, `checkRailLen/W/Flare`, `flangeway`, `flangewayDepth`, `bufferStyle` and its sizes, `bankRampAt/Studs`, `bankClimb`, `raisedOn`, label text; per points set (S5c): the points and throw groups | fits, joints, bed, bought track: "Set for the whole design: parts that meet must agree" (greyed, with that line) |
| **Ballast** (S1, S5a) | 0, 1 or 2 layers, design-wide; width from the gauge | per route and stretch: which; S5a: width each side in whole studs, square or sloped ends, absent under a stretch | narrower than the sleepers: "The ballast can't be narrower than the sleepers (8 studs)" |
| **Sleepers** (S5a) | `ownSleeperSpots`: every width + gap from each piece's start, square to the track; solid bed under points | move one along (whole studs on the baseplate grid, any on a 'track' underside), take one out, add one, lengthen each side in whole studs, turn (curves: fan or square); share one across parallel tracks (`expert.shared`) | a gap the rails can't span (the geometry agent's sleeper-gap rule): "The rails would span 9 studs here: 6 at most"; a sleeper under a blade's moving length |
| **Rails** (S5b) | both running rails end to end; flangeway gaps at frogs worked out; which rail is cut at a crossing by the solver | start and stop a rail (a gap, an isolating cut 1 mm wide), choose which rail runs through at a frog, a rail end's shape (square, tongue) | a gap on a curve under R40 without a check rail opposite: warning, not refusal |
| **Guard and check rails** (exists + S5b) | guard rails per route (card); check rails opposite frogs, editable in Trackwork (ends, shift, off) | guard rails per stretch (from–to), one side only, flangeway width per rail; check rails added by hand anywhere | flangeway under 2.5 mm: "Wheels need 2.5 mm" |
| **Points** (S5c) | toe where the routes part, blades by radius, heel and throw bar from `switchParams`, lever by `throwSide` | blade length, heel position, throw bar position (whole studs along), lever side and place (exists), which exits are live (`drop`, exists), per-set mechanism and blade style | a throw bar under a rail of other track: said by the existing "boxed" rule |
| **Frogs** (S5b) | at each rail crossing: flangeways, wing rails, the nose | nose length, wing rail length, flangeway each way; solid or open frog | — |
| **Joints** (S2, S3) | the design's Joint at every cut; ordinary ends between track pieces | per cut: its joint (`lego`, `axle`, `flataxle`, `butt`) | a joint that doesn't fit: "No room for an axle here: cut flat, held by the baseplate" (the cutter's fallback, said) |
| **Cuts** (S2, S3) | section 3 | section 3 | section 3 |
| **Studs and underside** (S1, S5a) | grid or follow; hollow with tubes along the edges, or at every corner | per route and stretch (settings); S5a: studs on or off per sleeper | a stud is never split: `studsAtCuts` stays design-wide and defaults to 'off' at a cut |

## 3. Custom cuts

**How cuts are made today** (the facts the design rests on):

- `splitTrack: 'lengths'` (the default): `planSections` (sections.ts) cuts each route square across, on whole studs
  from its start, only where its base is clear of all other track (`free`), never within 24 mm of points (`busy`);
  each piece is then **built as a track piece of its own**, with ordinary end connectors, its sleepers and studs laid
  out from its own start. So such a cut cannot pass through a stud: nothing is cut. Tables' seams are forced cuts of
  this kind already (`seamOf`: at the seam exactly, 'blocked' in points or a crossing): the precedent for hand cuts.
- Pieces whose bases overlap are one **section**, built as one body. A section too big for the bed is cut after:
  `middleCut` (a crossover across its middle, a stud-grid stepped path), `lengthwiseCut` (three tracks or more: a
  stepped path along the tracks near the bounding box's middle, `pathSplit`, clear of the points' keep-outs), then
  `bedCut` (straight `CutLine`s, cutter.ts `cutPiece`). Stepped paths run on the stud grid of the underside
  (`gridPose`), so they pass between studs; straight lines take studs off, give them whole to one side, or split
  them (`studsAtCuts`).
- Joints at a cut: every rail crossing it gets rail-end tongues (`railCrossings`, `jointKit`), the bed gets pegs and
  C-clips or axles (`pickSpots`), not within 12 mm of an earlier cut's joint (`jointsNear`).

**Hand cuts, three kinds:**

1. **Across a track** (S2). `DRoute.cuts: number[]`: whole studs from the route's start. Passed to `planSections` as
   forced joints (as a table's seam): the pieces either side are track pieces with ordinary ends. `DRoute.cutsLocked`:
   this track is cut **only** where its hand cuts are (and at table seams): no automatic lengths, no cuts where points
   begin. The card's "Keep these cuts" copies the automatic joints of the last build into `cuts` and sets the lock,
   so later edits elsewhere can't move them.
2. **Along a track's centre line, or between two tracks** (S3). `Design.expert.cutPaths[] = { id, pts: [x, y][],
   joint?, on: TwAnchor[] }`: a path in studs on the underside's grid, each run along a grid line (so stepped by
   construction: a diagonal drag is laid as stairs), from one edge of a section to another. Applied in `sectioned`
   before `lengthwiseCut`/`middleCut` with `splitOnPath` (which exists, takes any stud-grid path and makes the
   joints). `lengthwiseCut`'s limit (the middle of the bounding box, ±48 mm, full length) doesn't apply: the path is
   the user's.
3. **Dog-legged round a frog**: the same path, drawn round it. The plan shows the keep-outs (`pointsAvoid`: frogs 22
   mm, blades their whole moving length) while a cut path is being drawn, and the path snaps outside them. A
   per-cut `near: true` lets a path within 20 mm of a frog (the vendor's three-way has its frogs 20 mm from the
   centre-line cut): warned, not refused.

**What makes a cut invalid**, checked by pure functions before the build (`routecuts.ts cutProblem`, S3
`pathProblem`) and drawn red on the plan with the reason in the hint line; the build checks again and warns
("… at x, y (studs)", so it is ringed):

| fault | words |
|---|---|
| through a stud | can't be drawn: paths are on grid lines between studs; a cut across is on a whole stud of the track |
| less than 2 studs from the track's end or another cut | "A piece at least 2 studs long each side" |
| across a track, in points or a crossing, or where other track's base touches | "The cut isn't made: the track is one part with other track here (cut between the tracks instead)" (until S3: "not yet") |
| through a blade's moving length | "A blade moves here: cut before the toe or past the heel" |
| leaves a sliver (a part under 2 studs wide or 2,000 mm³) | "Leaves a sliver: move the cut 1 stud" |
| leaves a part in two bodies | "This part would be in two: the cut must run edge to edge" |
| doesn't reach an edge | "Carry the cut on to the edge of the part" |

**Automatic except where I cut.** Hand cuts are made first; every part that results is then treated as today: if it
fits the bed, done; if not, the automatic cuts (lengths, `middleCut`, `lengthwiseCut`, `bedCut`) apply to it. A route
that is `cutsLocked` (or, S3, a section locked in `expert.lockedSections`, by ident) gets no automatic joints; a part
of it that still doesn't fit the bed is cut to fit all the same (a part that can't be printed helps nobody) and the
warning says where ("a part of a track cut by hand only doesn't fit the 256 x 256 print bed at 0, 24 (studs): it's
cut again to fit (add a cut there)"). Bed-fit checks apply to hand-cut parts as to any other (`bake`'s `fits`).

**Which joint.** The design's Joint, or the cut's own (`joint`). Across-track cuts between track pieces are ordinary
track ends (no choice: that is what makes them stud-safe); a per-cut joint applies to path cuts.

**With "Long track cut into: Parts that fill the bed"** hand cuts across aren't made (as tables' seams aren't): a
warning says so. Path cuts work in both.

## 4. Vendor parts as the acceptance test

Acceptance list: the cover agent's hand-off (three-track and triple crossovers over the bed; 33 modular sub-parts;
radii under 24; about 95 sets that warn or overlap). Three cases, end to end.

**a. 'Crossover, three tracks, R104' with the reference's lengthwise cuts** (S3). Today: four sections cut across
only, 320–368 mm wide, pinned in `KNOWN`. The reference cuts along the track centre lines x = 0, ±16 between y = 28
and 52, and across at y = 16, 28, 40, 52. The template gains:

```ts
routes: [ /* as now; each through track: */ { name: 'Left', …, cuts: [16, 28, 40, 52, 64], cutsLocked: true }, … ],
expert: { cutPaths: [
  { id: 'c1', pts: [[0, 28], [0, 52]], near: true },      // the middle track's centre line (the three-ways' frogs 20 mm off)
  { id: 'c2', pts: [[-16, 28], [-16, 52]] }, { id: 'c3', pts: [[16, 28], [16, 52]] } ] }
```

Across cuts on a track inside the crossover are "one part with other track" today: S3 makes an across cut inside a
section a `CutLine` clipped to that track's base between path cuts (span), so across and along cuts compose into the
vendor's bases 0–16, detach parts 16–28 and middle sections 28–40, 40–52. Done when: every part fits 256 x 256, the
`KNOWN` entry is deleted, part count equals the reference's (declared, below).

**b. The modular R104 switch: base + detachable modules** (S2 for the cuts, S6 for the template). 'Switch R104
left' is one piece of trackwork. The vendor's base is the first 16 studs (branch at 8.85°, 1.24 over), detach 1 is
16–40 on the straight with the branch on to 15.75° at 28 along. The template:

```ts
{ name: 'Straight', …, cuts: [16, 40], cutsLocked: true },
{ name: 'Branch', …, cuts: [16.04 /* its arc length where the straight is at 16 */, 28.2], cutsLocked: true },
expert: { cutPaths: [{ id: 'c1', pts: [[-4, 16], [5, 16]] }] }   // one line across both tracks at y = 16, where they are one part
```

At y = 16 the two tracks' bases still overlap (1.24 studs apart), so the cut there is a path across the part (S3);
past where the bases part, each track's `cuts` are ordinary ends (S2). Each module is then also a template of its
own (the sub-part alone: its routes are the stretch, its ends ordinary ends), which S2 already builds.

**c. A set that warns "tracks run over each other"** (S1 + S5): 'Compact corner R40' (base + curved 45 detach). The
automatic shaping lays both tracks' sleepers through the overlap. Overrides: on the inner curve
`stretches: [{ from: 0, to: 6, own: { sleepers: 'bed' } }]` so the overlap is one solid bed as the vendor's base is;
`expert.shared: [{ routes: ['Outer', 'Inner'], from: 0, to: 6 }]` (S5a) for sleepers carried across both; and the
warning itself is silenced per place by `trackwork.points[key].force` (exists) where the vendor builds points the
solver refuses. Sets whose only fault is the warning text (the reference really does run them that close) get
`expert.accept: [{ at: [x, y], what: 'over' }]`: an expert "I mean this" mark, drawn on the plan, that turns that
one warning off there.

**Declaring "this must match the reference"** in tests: `test/reference.shared.ts`, a table per template:

```ts
REFERENCE['Crossover, three tracks, R104'] = { ends: [[x, y, heading], …],   // the library part's connexions, studs
  parts: 14,                       // printed track parts (moving parts and bought pieces not counted)
  outline: 'crossover3.json',      // optional: the part's outline polygon from the library picture, 1 stud tolerance
  fits: [256, 256] };
```

checked by `referenceSuite`: route ends match `ends` (the cover agent's `align.py` rule in TypeScript), the built
part count equals `parts`, the union of the parts' footprints covers the outline within tolerance, every part fits.

**Radii under the minimum** (R19.08, R14.68: the pass-through connector and two narrow-gauge crossing tracks). Needs:
`LIMITS.radius` min (and `planner.ts` `minRadius` defaults, `RADII`), the solver's split detection and check-rail
placement at tight radii (frog angles steepen; `switchParams` blade length has a floor), sleeper fan-out on the
inside of a tight curve (studs collide under R24 with `curveStuds: 'follow'`), flange clearance (test/flange-
clearance). It is a **separate geometry job**, not expert mode: the limit exists because the geometry was never
proved below it. Recommended shape once proved: `LIMITS.radius` min 12, plain track only below 24 (no points), with
the warning "Tighter than R24: long wagons won't take it". No expert gate: a limit is a limit for everyone.

## 5. The editor

**The switch.** There is no stored mode. A route "is expert" when it has overrides; that is derived, never set. The
editor has one **Expert tools** toggle (toolbar, remembered per browser, not in the design) that shows: the layer
filter, the card's override rows and Cuts section, the "what's overridden" highlight. Off, the plan still draws a
small mark on routes that carry overrides and the card says "Edited by hand: 2 cuts, 1 setting · Reset to
automatic" (settings are never silently in force). Why not a per-route Simple ⇄ Expert switch: it would be a second
source of truth beside the overrides themselves (what does "simple" mean on a route with cuts: ignored? deleted?);
derived state can't disagree with the data. Why not a global mode in the design: a design opened by someone else
would behave differently for a reason not visible on the plan.

**Selection and hit testing.** Typed ids: `{ kind: 'route' | 'cut' | 'cutpath' | 'sleeper' | 'rail' | 'check' |
'points' | 'lever' | 'frog', route?: string, id: string }`. One `hitTest(w): Item[]` in canvas.ts replaces the
per-kind tests (route, handle, lever, check rail), nearest first, filtered by the layer filter ("Edit: tracks / cuts
/ sleepers / rails / points"; tracks is the default and is today's behaviour). S2 adds 'cut' only.

**Drawing.** Automatic items as today. Overridden items in the accent colour (orange, as Split's preview); "Show
what's overridden" (with Expert tools) dims the rest. Hand cuts: a line across the track with a small scissors tick;
locked tracks' cuts solid, others dashed for the automatic joints (from the build's overlay).

**Reshaping a route with overrides.** Positions are studs from the route's start, so:

- move, turn, mirror, copy: nothing to do;
- turned end for end (`reversedRoute`): `at → L − at`; split: each side keeps its own, the second's less the split
  point (a cut exactly at the split is dropped: the split is the joint); join: the second's shifted by the first's
  length;
- a segment reshaped by a handle or a card field (`changed()` in main.ts compares each route with what it was): an
  item stays in its segment at the same distance from that segment's start (so lengthening the straight before a
  curve doesn't walk a cut into the curve); past its segment's new end it goes to that end; if its segment is gone
  it keeps its distance from the route's start;
- an item whose place is gone (past the route's end, or its route deleted for `expert` items) is an **orphan**: kept,
  not built, listed in the card ("1 cut is past the end of the track: Re-attach at the end · Delete"). Nothing is
  dropped silently.

**Undo.** One step per action (a cut added, moved, deleted; lock toggled; reset). Number fields coalesce within a
second, as every field does (`coalesceNext`).

**The card.** A section per layer in the sectioned card (cardsections.ts): **Cuts** (S2): the list (studs from the
start, a field each, ×), Add a cut (then click the track), Keep these cuts (lock), Automatic cuts (reset).
**Settings on this track** (S1): the override row that Gauge already has (`overrideRow`): value in force · "Design
default" when unset · "Use the design default".

**Connections** (S4). Derived, not stored: two tracks are connected where an end of one lies on an end of the other
in line (within 0.01 stud and 0.1°: `meeting`, exists), or an end lies on another's centre line in line (a branch).
Storing records would add a second truth that can go stale (routes renamed, pasted, edited in a file); the only
thing derivation can't say is "these touch but are not joined", which is stored: `expert.apart: [a, b][]`.

- Moving a track moves everything connected to it (the connected set, worked out at the press); Alt held moves it
  alone (and so takes it apart; it re-joins by snapping, as today).
- Reshaping (a handle, a field): what is connected beyond the changed place is carried rigidly by the change of the
  route's end pose. If the carried set is also connected back to the part that didn't move (a closed loop), the
  loop can't stay closed: the reshape is allowed, the far connection opens, and the hint says "Opens the joint at
  T7's end" before the mouse is let go (drawn as an open-joint mark).
- Detach: Alt-drag, or "Take apart" in the selection bar (adds to `apart`).
- Selection: double-click selects the connected set.

## 6. Dual gauge splitting into its gauges

**What exists.** Dual-gauge plain track (third rail or centred four-rail), crossings, 'Dual gauge switch R40
left/right' (both gauges through a standard-gauge R40 switch: the third rail runs on through points whose branch
leaves away from it, base.ts `thirdRailAt`, network.ts cutting the sprung plate back), 'Dual gauge turnout R36 …'
and 'Dual gauge switch R36, narrow gauge branch …' (drawn as separate routes), the 'Dual gauge slide' templates.
The solver **refuses** points of a narrow gauge on dual-gauge track where they aren't built (`Split.dual: 'side' |
'centre'`, solver.ts `onDual`): those are the missing cases.

**Where it sits: simple-mode geometry.** A narrow or standard route branching off a dual-gauge route should become
the right points automatically; expert overrides (blade length, which rail is cut) come on top like for any points.

**Job description (for a geometry agent; not built here).** Make the solver's refused `dual` splits build:
1. *Standard gauge leaves, narrow carries on* (and the mirror): the standard branch's rails cross the third rail: a
   frog on the third rail with its flangeway and a check rail on the shared rail; blades for the standard gauge only.
2. *Narrow gauge leaves to the shared-rail side*: narrow blades (one on the third rail, one on the shared rail),
   no crossing of the far standard rail.
3. *Narrow gauge leaves away from the shared rail* ('side'): its outer rail crosses the far standard rail: a frog
   there, check rails both gauges.
4. *Centred narrow gauge leaves* ('centre'): two frogs.
5. *The split proper*: one dual route ending where a standard and a narrow route start (no moving parts when the
   narrow gauge keeps the shared rail: a "slide" is only needed to change which rail is shared).
Each: the solver emits the split with which rails cross which; `planPieces`/`networkSplits` build blades at each
route's own gauge (mixed-gauge points exist: `ownGaugeSwitch`); templates for every hand; assembled, flange-
clearance and printable tests; no supports; radii R36 and R40 first, then any. Reference: the vendor's dg turnout
left/right (ends in the library) for case 1 and 2.

## 7. Performance

- No overrides: the one extra cost is reading `DRoute.cuts` (nothing) and one `some()` in `buildAll`.
- A hand cut changes `secplan`'s key and the keys of the sections whose pieces changed (their sub-routes are in the
  key); every other section is found in the cache. Routes' `cuts` are **not** on the solver's `Route` (they would be
  in `netKey` and rebuild the whole network): the build takes them from the design beside it, by place.
- Setting overrides: per group (section 1).
- Budgets: the templates showing expert features get entries in `BUDGET` (test/templates.shared.ts); the
  perf-guard tests cover them as every template (cold and warm).

## 8. Tests

- **Identical when unused**: every template and saved design builds the same pieces (names, volumes, triangle
  counts) before and after each stage (recorded with a throwaway script against origin/main; the four heaviest left
  to CI's own suites).
- **Property: apply → reset = automatic.** For each override kind: build A; add the override, build; remove it,
  build B; A and B byte-identical (STL bytes). And apply twice = apply once.
- **Pure functions**: `resolveOptions`/`sourceOf`; `cutProblem`; `followCuts` (reverse twice = same; split then join
  = same; reshape keeps segment and offset; orphans kept).
- **readDesign / limits**: old designs unchanged; malformed overrides dropped; cuts rounded to whole studs, sorted,
  de-duplicated, clamped to 0..2000.
- **Cuts are printable**: a hand cut never passes through a stud; both parts are one body each, print without
  supports, and go together (test/assembled.shared.ts).
- **Reference**: `referenceSuite` (section 4).

## 9. Stages

Each leaves main green and ships something usable.

| | scope | the user sees | tests | size |
|---|---|---|---|---|
| **S2** (first) | `DRoute.cuts`, `cutsLocked`; routecuts.ts; planSections forced joints; card section, Add a cut on the plan, cut marks; template | "Cut this track here", "Keep these cuts" | routecuts, sections, design-read, assembled + printable for the template, identical-when-unused | ~500 lines |
| **S1** | overrides.ts (`resolveOptions`, `ROUTE_KEYS`), `DRoute.own`, `buildGroups`, the card's override rows for ballast, sleepers, sleeper sizes, underside | a track on ballast beside one on sleepers, in one design | overrides, design-read, apply→reset identical, template, budgets | ~600 lines |
| **S1b** | `DRoute.stretches` (from–to), plan highlight, card list | "ballast from here to here" | same | ~300 |
| **S3** | `expert.cutPaths`, path drawing on the grid with keep-outs, `splitOnPath` in `sectioned`, across cuts inside sections, section lock; un-pin the three-track crossovers in `KNOWN` | cuts along and between tracks; the monster crossover fits the bed | pathProblem, assembled-crossover3 clean, reference part count | ~900 |
| **S4** | connections (derived), move and reshape carry, `expert.apart`, Alt, double-click | joined tracks stay joined | pure connected-set and carry tests, browser smoke | ~500 |
| **S5a** | sleepers and ballast per feature, shared sleepers | move, add, remove sleepers | geometry agent's span rule, apply→reset | ~700 |
| **S5b** | rails, frogs, guard and check rails per feature | rail gaps, which rail is cut | flange clearance | ~900 |
| **S5c** | points: blades, heel, throw bar, per-set settings | per-switch settings | switch suites | ~700 |
| **S6** | vendor modules and the remaining sets as templates, `referenceSuite` | the 33 modules, the ~95 sets | reference | data, ~1500 |

**Why cuts before settings.** Cuts across a track needed one new argument to `planSections` (the tables' seams had
already cut the path) and nothing in the build's settings plumbing; they are the most asked-for concrete thing; and
route-owned storage, the follow rules and the card section they bring are the pattern S1 reuses.

## 10. Decisions for Aaron (each defaults to the recommendation)

1. **No stored mode; one "Expert tools" toggle.** A route is expert when it has overrides. Recommended (section 5).
   Alternative: a per-route switch in the card.
2. **Connections are derived from tracks that meet**, with Alt to move one alone and a stored "taken apart" list;
   not explicit connection records. Recommended.
3. **Routes that are one part share one set of part-level settings** (the first route's with overrides wins, with a
   warning), rather than refusing the override. Recommended.
4. **A cut across a track is always an ordinary track end** (never a tongue joint through a body), so it can't pass
   through a stud and the pieces are standard pieces. Recommended; a per-cut joint only for path cuts.
5. **Radii under R24 are a geometry job for everyone**, not an expert-only relaxed limit. Recommended.
6. **Gauge stays where it now is** (design default + per route, done); the same "design default → this track"
   pattern is the answer to settings clutter: with S1 in, the Ballast and Sleepers groups can show "3 tracks have
   their own" and the per-switch groups move to the points' own card in S5c. Recommended.

## 11. State

(kept current by whoever builds a stage: what is built, what is next, traps)

- Design document: this file.
- **S2 is built: hand cuts across a track.** `DRoute.cuts` (studs from the start) and `cutsLocked`; pure part
  `src/app/routecuts.ts` (clean, problems, reverse, split, join, follow a reshape, lost cuts); build side
  `src/app/handcuts.ts` (cuts by place on the ground, mapped onto whatever routes the build cuts into pieces) and one
  argument to `planSections` (`hand`: forced joints as a table's seam; `blocked` says which weren't made); in build.ts
  only `sectioned` (the plan's key and warnings, `overlay.joints`) and two lines in `buildOne`. Editor: the card's
  "Cuts into parts" section (a field per cut, ✕, Only these cuts, Add a cut… then a click on the track, Keep the cuts
  it has now, Automatic cuts), orange lines on the plan (dashed while the app may add its own), `followHandCuts` in
  main.ts `changed()`. Templates (Features): 'Straight cut into parts by hand', 'Curve and straights cut into parts by
  hand'. Tests: test/routecuts.test.ts, test/handcuts.test.ts.
- **S3 is built: cut paths along and between tracks, and across-cuts selected and dragged on the plan.**
  `Design.expert.cutPaths[] = { id, pts, joint? }` (studs on the plan). Pure part `src/app/cutpaths.ts`: `cleanPaths`
  (readDesign), `gridPath` (a path laid on the build's stud grid, a slant as steps of 2 studs or more), `pathProblem`
  (before the build: a run under 2 studs between turns, crossing itself, under 2 studs beside another path, down a
  rail, through a blade's moving length, within 2 studs of a frog), `moveCorner`, `sharedMove` + `pathTracks` (a path
  goes with the tracks within 12 studs of it when they all move, turn or mirror together; else it stays). Build side:
  `handcuts.ts designPaths` (the paths on the grid in mm, the impossible ones left out with why), `geom/pathsplit.ts
  cutOnPaths` (every path cuts every part it runs through from edge to edge, again after the others, so a path from
  one cut to another works; joints along its runs as a stepped cut's, `pathJoints`; refused there: ends inside a
  part or short of its edge, a sliver, a side in two bodies). In build.ts: `sectioned` (the paths that
  reach a section are in its key and cut its body before any automatic cut; parts they leave are cut again only if
  still over the bed), `switchByHand` (a lone switch's base, built by `buildSwitches`), the warnings and
  `overlay.pathsNot` at the end of `buildOne`, `overlay.cutting` (grid, rail offset, blades and frogs: what the
  editor draws and checks against). Editor: the Cut paths panel (Add a cut path…, each path's Joint and ✕, why one
  wasn't made), canvas.ts (clicks snapped to grid corners, Enter ends, Backspace takes a point back, Esc cancels;
  click selects a path or an across-cut, drag a corner, a whole path, or an across-cut along its track; Delete;
  one undo step each), `followCutPaths` in main.ts `changed()`. Templates: 'Crossover, three tracks, R104' (cut
  by hand to fit the bed: its pin is out of `KNOWN`), 'Switch R104 left|right, base and detachable modules' (the
  kit's base, detach 1, detach 2, track terminator). 'Modular triple crossover R40'
  (across at 17 and 31 studs, its pin out of `KNOWN` too). Tests:
  test/cutpaths.test.ts (pure), test/templates-cutpaths.test.ts (the modules against the library's ends, studs,
  identical without paths, a moved path, what's refused), test/cutpaths.shared.ts (no stud cut: run by
  `goesTogether` on every design with cut paths).
- **How S3 differs from sections 3 and 4 above** (decided while building): (1) there is no `on: TwAnchor[]` on a
  path and no `near` flag: which tracks a path goes with is worked out (`pathTracks`), and the frog rule is one
  number (`FROG_CLEAR`, 2 studs: the kit's centre-line cuts are 2.5 from the three-ways' frogs). (2) An across cut
  inside points or a crossover is not a `DRoute.cuts` entry turned into a clipped `CutLine`: it is drawn as a path
  across the part (the card's across-cuts stay ordinary track ends only). (3) The kit's "detach 1" of the R104
  switch ends square across at 28 studs, and from there the straight is cut along its centre line (detach 2 and the
  track terminator): the library's 15.75° end of the branch there is its logical end, not the cut. (4) Path cuts are
  made only with Long track cut into: Track pieces (as across-cuts); the other way of cutting says so. (5) With
  baseplate edges set, a section cut by hand paths is not cut again at the baseplates' edges. (6) No
  `expert.lockedSections`: a part left by hand paths is cut again only when it doesn't fit the bed.
- **S1 is built: settings of a track's own.** `DRoute.own` (routeown.ts: `ROUTE_KEYS` = the part keys `ballast`,
  `sleepers`, `sleeperWidthStuds`, `sleeperGapStuds`, `curveStuds`, `bottomStyle`, `undersideGrid`, `grip`,
  `legoTrack`, and the track's own `bankRampAt`, `bankRampStuds`, `bankClimb`; their labels, choices and ranges held
  to settings.ts by a test; `cleanOwn` in readDesign, `clampOwn` in clampDesign). Pure part `src/app/overrides.ts`:
  `resolveOptions` (defaults → design → route → feature; other keys ignored, `ignoredOwn` says why), `sourceOf`,
  `liveOwn` (an own value equal to the design's is none), `partsOf` (one part: beds within `PART_MARGIN`, 16 mm, of
  each other, which takes in points and crossings, and a track passing within a lever's reach, `LEVER_REACH`, of where
  two others meet in points or a crossing; tracks joined end to end in line are two parts unless dual gauge or
  their gauges differ), `partGroups` (each part takes its first track's own, warned by name; parts that come out the
  same are one group), `inForce`/`inForceAll` (the plan and the card). Build: `trainBuild` in build.ts picks
  `buildTrain` as ever when no track has part settings of its own (identical output by construction), else
  `buildGroups`: each group a sub-design (its tracks with their part own taken off, `withoutPartOwn`; the group's
  settings as its options; the cut paths drawn by its tracks), its own `settingsKey`, so a track's own changed
  rebuilds its group only; parts numbered on across groups; overlays merged (the cut-path keep-outs of every group).
  Bank ramps need no group: `bankRolls` reads the track's own. Editor: the card's **Bed and underside** section (a
  row each, the Gauge row's pattern: a choice whose first entry is "Design default: …", the design's said under a
  value of its own with Use the design default; greyed with the Settings panel's reason where it can't apply, or
  "one part with T2" where the track takes another's), Bought track under Cuts into parts, the ramps under Shape on a
  track with a banked curve; Settings says which tracks have their own of a setting; the plan draws each track's
  ballast and sleepers as in force. Templates (Features): 'Double track, one on sleepers, one on ballast', 'Station track on a
  solid bed, the line beyond on sleepers' (not ballast against none along one line: ballast lifts the track a plate, and
  `ballastSteps` warns where two tracks joined end to end aren't as high as each other). Tests: test/overrides.test.ts (pure), test/overrides-build.test.ts (each group is
  the design's build with its settings, byte for byte; reset is byte-identical; the part rule; bought per track).
- **S1b is built: stretches of a track with settings of their own.** `DRoute.stretches[] = { from, to, own }` (whole
  studs from the track's start; `own`: the part keys but for bought or printed, `STRETCH_KEYS`). Pure part
  `src/app/stretches.ts`: `cleanStretches` (readDesign: in order, none over another, at least 2 studs),
  `liveStretches` / `lostStretches` (as built: an end under 2 studs from the track's end or the stretch before is taken
  there; one past the end is kept, said, not built), `stretchProblem`, reverse / split / join / follow a reshape
  (`routecuts.ts alongAfter`, which `followCuts` now goes by too), and `expandStretches`: the design the build builds,
  each track with stretches cut at their ends by `splitRoute` (so what's on the track goes with its piece: hand cuts,
  hand edits, ends, heights, banks), every piece a track with the settings in force on it as its `own`, named for
  where it is ("Main (12 to 20)"; the first keeps the track's name). Build: `buildAll` builds the expanded design
  (`buildWhole` is the build as it was) and says the plan's trackwork of the design's own tracks again
  (`TrackworkItem.routes`); with no stretches the design is passed on as it is (the same object: identical by
  construction). From there S1 does the rest: pieces are tracks with their own, joined end to end in line, so two
  parts; inside points or beside other track the part rule applies and the warning names the piece. Editor: the
  card's Bed and underside has **Stretches with their own** (From, to, ✕, a row per setting whose first entry is "As
  the track: …", Add a stretch), the plan draws ballast and sleepers per piece and an orange line down a selected
  track's stretches, `followOwnStretches` in main.ts `changed()`. Template (Features): 'Track on sleepers, a stretch
  of it on a solid bed'. Tests: in test/overrides.test.ts and test/overrides-build.test.ts (no new files: the shards
  stay as they were).
- **How S1b differs from section 1:** (1) `resolveOptions` has no `at`: the place is resolved by cutting the track
  (`expandStretches`), then per piece. (2) Stretches aren't placed or dragged on the plan (numbers in the card only).
  (3) A stretch's one-part lock isn't shown on its rows: the build's warning says it, by the piece's name. (4) Ballast
  beside none is a step of a plate in the rails (3.2 mm, 6.4 with two layers): said in the card and the help,
  not warned by the build.
- **S1 and S1b as landed (2026-11-11).** Checked: tsc and eslint clean; the identical-output baseline over the 303
  templates and 3 saved designs that have none of this (the four heaviest left out) against main: 306 the same (names, triangles, volumes, vertex hashes, warnings: 304 as at
  d3edd5d, and the two dual-gauge R36 branch switches that 1beba2c changed as at 1beba2c), 0 different, cold 872.3 s
  before and 674.6 s after (a shared machine: noise);
  test/overrides.test.ts and test/overrides-build.test.ts (each group is the design's build with its settings, byte
  for byte; a track's own or a stretch taken off again is byte-identical; the part rule; bought per track), shards,
  coverage, templates-features and assembled-features with the three new templates, the browser smoke test. Found
  on the way and put right: the plan's click on a track's band looked as far as the widest ballast there is, and so
  found a route's end before a narrower track's band near it (the smoke test: now as far as each width in turn);
  ballast against none along one line is a step of a
  plate (warned, `ballastSteps`); 'Double track, one on sleepers, one on ballast' has 17 edges shared by more than
  two triangles, as its two tracks have alone (pinned in `EDGES`). Its budget (25 s) is not from CI's log yet. 'Station track on a solid bed, the line beyond on sleepers' has 5 such edges
  (pinned at 7). **Not this stage's, found on the way:** a straight joined onto the end of 'Left switch (LEGO)''s
  branch (x -12.955183, y 32.692665, heading 22.5) runs into switch-base2 by 2.61 mm3 at the right rail (-84.2,
  268.8, 6.0), built in one go with no settings of its own too (track pieces or not): so there is no template of a
  siding with its own settings straight off a switch, and it wants a geometry look.
- **How S1 differs from section 1:** (1) no stretches yet (`at` is not an argument of `resolveOptions`: S1b adds it
  with `DRoute.stretches`). (2) The first set is the reviewed table's cheap ones (above); check rails, flangeways,
  buffer stops, `raisedOn` and labels stay design-wide. (3) The bank keys are per track, never a part's (they shape
  the track's own heights, not a part's body). (4) Groups aren't shared out to helper workers (`mayHaveJobs` is false
  with part settings of a track's own: a job's result would be kept under another group's settings key): a big design
  with per-track settings builds in one worker. (5) Monorail beams are built once, beside all the train track, as
  before. (6) The part rule's warning: "T2 and T5 are one part (they meet in points or a crossing, or lie side by
  side): both take T5's Ballast".
- **S4 is built: connections between tracks.** Derived, not stored. Pure part `src/app/connections.ts`: `joints`
  (every end that lies on another track's centre line, in line with it there, within 0.05 stud and 0.5°, the numbers
  `splitmerge.ts meeting` goes by: on its end, where the two run on or part as points do, or part way along it, a
  branch off its side; a narrow-gauge end on dual-gauge track where that track's narrow gauge lies, `gaugeMeet`; never
  monorail with train track; tracks that only cross aren't joined), `connectedSet` (through others; not through
  joints taken apart), `planCarry` / `applyCarry` / `openedBy` (what a reshaped track carries: below), `carryChange`
  (the same for a change typed on a card), and the taken-apart list `Design.expert.apart: [a, b][]` (route names;
  `cleanApart` in readDesign: pairs of routes there are; `setApart`; `pruneApart`: a pair that no longer touches is
  forgotten at the next finished action, so put together again they're joined as any two tracks; `renameApart`,
  `splitApart`, and a merge, in splitmerge.ts). **Move:** a drag, the arrow keys, Mirror and Turn take the connected
  set along (worked out at the press; a locked track in it holds the move, and the hint says so); Alt held while
  dragging moves the selection alone, the joints it leaves ringed in red, "Took A apart from B" said when it's let go
  (nothing is stored: they no longer touch). **Reshape** (an end or a handle dragged, a handle nudged by the keyboard,
  a number, Flip or ✕ in the card's Shape, Start x, y and Heading in its Place): the track has a fixed end and a place
  the change begins; what's joined to it before that stays; what's joined past it goes with its joint's place on the
  track, turned and moved as that place is (the far end's group first; a branch stays on its track: in the changed
  piece at the same distance from that piece's start, past it as much further on as the piece grew, on a tail laid
  anew at the same distance from the fixed end, the new end at most); worked out from where everything was at the
  press, so there's no drift and Alt (alone) or Esc puts it back exactly. Tracks reached from both sides (a loop)
  stay, and the joint at the changed side opens: the hint says "Opens the joint between T7 and T1" while the mouse is
  down (both ends ringed in red) and "Opened the joint …" after. The carried tracks aren't snapped to, nor guides
  taken from them. **On the plan:** a dot at each joint, an orange ring with a bar where two were taken apart, a
  small ring on an end joined to nothing (not a buffer stop's); the legend's joint row hides them. A click on a
  joined end selects the joint (ringed), and so does selecting just its two tracks (a branch's joint is under its
  points' mark, which takes the click): **Take apart** / **Join** in the selection bar (one undo step each). A
  double click selects the connected set. What's on the carried tracks goes with them with no code of its own: hand
  cuts, stretches and own settings are the routes', hand edits go by their anchors (`followTrackwork`), a cut path by
  `sharedMove` of its tracks (they now all move). Speed: the joints are worked out when the tracks change (kept by a
  key of their places and shapes), the connected set and the carry plan once at the press; a mouse move applies the
  plan and checks the watched joints only. Measured on 150 tracks (Chrome, this machine): the mouse-move handler 0.1 to
  0.3 ms before and after, whether one track moves, a chain of 15 or one net of all 150; a redraw 3.7 ms before, 3.6
  after; a redraw in the middle of a drag 4.7 to 5.1 ms before (one track moving), 5.9 to 7.9 with a chain of 15
  carried, 21 with a net of 150 carried, which is what dragging 150 selected tracks cost before (19: each moved track
  is traced again); finding the joints of 150 tracks 0.7 ms. Tests: test/connections.test.ts (joints: chains, either way drawn,
  branches off straights and curves, points, a loop, crossings and near misses, monorail, dual gauge; apart: kept,
  pruned, renamed, split, merged, read from a file; carry: exact places, there and back, from either end, branches,
  a loop, a locked track, the card's changes, and that hand edits and cut paths follow), the browser smoke test's
  "joined tracks" step. Landed as 194017c (the smoke step failed on CI: the trap below) and fcdc081 (CI green).
- **How S4 differs from section 5:** (1) the tolerance is `meeting`'s (0.05 stud, 0.5°), not 0.01 and 0.1°: one rule
  for Merge and for joints. (2) Two tracks starting at one point the same way (points drawn as two routes, as the
  switch templates are) are joined, as a branch off the side is. (3) In a loop the rest stays where it is and the
  joint at the **changed** side opens, rather than the rest swinging round and the joint at the far side opening:
  either way one joint opens, and this way only the track being reshaped moves and the gap is under the pointer.
  The section-5 way is built too, as a choice (2026-11-11, Aaron's "do it all"): **Loops open at** in the legend beside
  Clicks pick (with the expert tools; remembered in this browser, not in the design): *the changed end* (default, as
  above) or *the far side* (the rest of the loop swings round with the change and the joint at the reshaped track's
  fixed end opens). `connections.ts LoopOpens`, `planCarry(..., loop)`, `carryChange(..., loop)`.
  (4) `apart` is per pair of tracks, not per joint: two tracks that meet twice (an oval of two) are taken apart at
  both. (5) Alt+drag stores nothing: tracks that no longer touch aren't joined; `apart` is only what Take apart
  writes, for tracks that still touch. (6) Alt with the arrow keys isn't a thing (the browser's own keys): take the
  joint apart first. (7) Dragging an end that is itself joined to another track takes that track along (it is "what
  is joined past the change"): hold Alt to pull the end off it.
- **S6 is begun: the modular kits as templates** (2026-11-11). Each kit is the whole piece of trackwork cut by hand
  paths into its modules (src/app/templates-ref-kits.ts; the R104 switch's, three-way's and double slip's in
  design.ts): 'Three-way R104, base and detachable modules' (base triple, detach 1 triple, the two triple detach 2),
  'Double slip R104 left|right, middle and detachable sections' (two detach sections of 16 studs and the 8-stud
  middle), 'Double crossover R104, bases and detachable modules' (four bases, four detach 1, four track terminators,
  the middle), and the compact R40 switch's base with each of its five detachable sections, each hand ('Switch R40
  left|right, compact base and standard | short | curved 45° | curved 90° section', 'Yard switch R40 …, compact base and
  rail yard section'). test/templates-kits.test.ts holds each kit's modules to the library's ends (`KITS`: the
  `MODULES` pattern, with a width where a module's ends are on its neighbour's edge too) and the R104 switch's points
  and lever to the library's base (design.ts `r104Work`: toe 16 mm on, lever 7 studs out and 5 in).
  The compact R40 kits are drawn as the kit is made, not cut by a path: the base's two tracks (16 studs of straight,
  22.5 degrees of the branch) and the section's two joined onto their ends, with Cut where tracks join in trackwork
  (jointcuts.ts `jointClusters`, `clusterCut`: two joints beside each other, each on the other track's bed, have one
  cut, square across each track at its own joint, the two lines meeting between the tracks). Their 14 parts' ends
  are the library's (to 0.01 studs; the rail yard section's 0.03).
  **Where a kit differs from the maker's, and why:** a cut path is on the stud grid, so the double slip's sections meet square to the straight track 4 studs from the crossing (the maker's
  are square to the line between the two tracks, 11.25 degrees off: stepped, the path would run down a rail); the
  double crossover's two middle sections are one part (they meet where the crossovers cross: through the frogs);
  on sleepers a compact detachable section's two tracks aren't joined where they've parted (two parts).
  **Not templates, and why:** (1) the kits' modules alone are templates now (2026-11-18: 'Switch R104 base',
  'Switch R104 detach 1', 'Switch R40 compact base', each `, left` and `, right`; templates-ref-kits.ts
  `REF_MODULES`, test/templates-modules.test.ts: each one track part, its ends on the part's outer edge where the
  library has them). What kept them out, each put right in general: a branch's end row kept a stud just past the
  straight's end, on its rail's line (the straight's own rail tongue ran through it, and the next piece's rail lies
  there): an end's stud is kept off every other route's rail lines a stud past its ends at the piece's edge too
  (crossing.ts `clearOfRails`). A bed's end face flush with its end connector's back is joined with a sheet of no
  thickness and a hollow corner wherever anything else of the piece meets it at an angle (edges shared by four
  triangles; a lone R104 8.85-degree curve on a solid bed has them): **found, not landed.** The bed run on 0.05 mm
  into its end connectors, inside the connector only (branch `bed-rooting`, crossing.ts `bedEnds`), takes them all
  away, but the kernel's result then differs enough to shift the underside's posts, tubes and walls near track ends in
  some 70 other designs (parts 40 mm3 lighter or 145 heavier), none traced yet; and on ballast it lost 12 mm3 by a
  peg. So the R104 base's edges are allowed as found (test/assembled.shared.ts `EDGES`: 11 left, 8 right). Also
  found on the way: the build's result depends on the order its solids are made in (the end connectors made before the
  rails instead of after, nothing else changed: 7 of 24 designs differed by 0.6 to 17 mm3). A support
  cut back from the part near it was a stack of layers each a hair into the next, a ledge a thousandth high round
  every layer, in the file triangles of no area up its walls: layers of one outline are one slab, and each slab stands
  exactly on the one under it (supports.ts `cutBack`). A detach 1 alone is two tracks side by side with no points:
  accepted (`expert.accept`). **Not done: a base and its detach 1 built alone don't go together with each other** (about
  200 mm3 of each in the other at the joint: each track's end is square to that track, so the wedge between the
  straight's end line and the branch's is in both modules; the kit template, one cut across both tracks at y = 16, is
  the one whose modules mate). Putting it right wants a track end cut along a line that isn't square to it. (2) The
  double slip crossover and its variants, and the double slip monster crossover: four R104 double slips whose
  diagonals run on into each other and cross between the tracks. They build (23 s), but the four sets of points
  round that crossing have their levers in the way of the other diagonal ("the lever of the points at 8, 0 is in
  the way of a train on another track"), two sets' plates lie 45 mm3 in the next slip's bed (the beds at two
  heights of network.ts `bedClear`, between slips here), a sprung blade has no lip, and the middle (the kit's two
  crossover adapters, which meet at the crossing: through its frogs) is 272 mm wide. The maker's adapters have no
  levers on those four sets. (3) The compact R40 "perpendicular" 3T sets are templates now ('Perpendicular turnout R40, three tracks,
  left|right', templates-ref-joints.ts: the kit, `perpendicularR40`, and its eight plain pieces, track pieces with
  ordinary ends). What kept them out was no cut: a track piece ending part way round a curve had its rails cut flush
  with its end connector's tongues, and the union left a wedge of rail there (crossing.ts `rooted`); and its
  5.625-degree piece came out in two halves (no sleeper fits between its connectors: a bed there now).
  test/track-ends-whole.test.ts. **Left:** a printed curve whose length isn't a whole number of 8 mm steps is cut 10
  studs along (sections.ts: the last place looked at is a step short of the end's margin, taken for points ending the
  free stretch), so each printed R40 22.5-degree curve of a set is two parts; put right (branch `fix-end-margin-cut`)
  it changes the part count of some 60 of the first 350 designs, the sets with printed curves: Aaron's to decide.
- **The editor's side of section 5 is built: typed selection, stretches on the plan, joints in the Trackwork panel,
  the Expert tools switch, the Pick list.** Pure part `src/app/items.ts`: `Item` (the typed ids: `route`, `table`,
  `cut` (route, k), `cutpath` (id), `stretch` (route, k), `joint` (a track's end, or its two tracks)), `hitItems` (the
  one hit test for the expert kinds, each by its shape: a cut a line across its track, a path its runs and, selected,
  its corners, a stretch its band and its two ends, a joint its place; the smaller thing first, so a cut on a stretch
  can be picked, then the nearest), `itemLabel` / `jointWhere` (what each is called), `alongBeyond`, `dragStretchEnd`,
  `dragStretchWhole`, `newStretchAt` (where a dragged stretch may go, and the words for why it stopped), `byHandNote` /
  `designByHandNote` / `EXPERT_SECTIONS` (what the Expert tools switch hides, and what is said meanwhile), `PICKS` /
  `picks` (the Pick list). **Selection** (canvas.ts): the tracks and tables as ever, and beside them one `selItem` (a
  cut, a cut path, a stretch or a joint; `items()` gives the lot); `hitTest` is what a press, the pointer's shape and
  the hover mark go by, in this order: a handle, a lever, points or a check rail's end, a corner or end of the selected
  item, a track's end, then (Select) a cut, cut path, stretch or joint, a table's name, a track. The selection bar
  says what the item is and has only its buttons (`#selbar.item`); its card (`#itemcard`, over the routes' cards) has
  its numbers to type (a cut's studs, a stretch's from and to, a path's corners: `setPathCorner`), Delete, a joint's
  Take apart or Join. Delete takes it out, the arrow keys move it a stud (Shift: eight; a cut or a stretch along its
  track the way the arrow points, `nudgeItem`), Esc lets go; one undo step each. **Stretches on the plan:** a click
  on a stretch of the selected track selects it (its track stays selected; the track's handles are away meanwhile),
  a drag moves it or one of its ends on whole studs, held at the track's ends and the stretch beside it with why said
  in the hint line and by the pointer; Add a stretch… (the card) then a press and drag along the track lays one in
  the room there; the card's numbers follow (`host.live`). **Joints:** a row each in the Trackwork panel (Joints
  between tracks: the two names, where, joined or taken apart; hover rings it, a click selects it, Take apart / Join
  in the row), from the design's joints as they are (not the build). **Expert tools** (the routes panel's heading;
  `btd-expert` in localStorage, off to start with): hidden, a card has no Bed and underside, Cuts into parts or own
  bank ramps, the Cut paths panel is away unless the design has paths, and a click takes no cut or stretch (they stay
  drawn); a track with any of it says "Has 2 cuts by hand, 1 setting of its own, 1 stretch" with Show. **Clicks pick**
  (the legend, with the tools shown; `btd-pick`): Everything, or one layer (tracks and tables; cuts and cut paths;
  stretches, then every track's; joints, then a click on a joint selects it, a branch's too; points, levers, check
  rails); in Select only. Tests: test/items.test.ts (the hit test, the names, the drags held to what `stretchProblem`
  takes, the switch's notes, the list), five steps in the browser smoke test.
- **How that differs from section 5:** (1) the selection is the tracks and tables plus one item, not a list of
  items of any kind (since 2026-11-18 several cuts and cut paths, see below). (2) Ids are a track's place in the list and the
  item's place in the track's list, not names: they are let go of whenever the list changes under them (undo, a
  track deleted, a card's ✕). (3) The switch is in the routes panel's heading, not the toolbar: the toolbar has no
  room left at 1440 px. (4) The Pick list's default is Everything (what a click took before), not tracks only; its
  kinds are the ones there are (no sleepers or rails yet). (5) Hidden, the card says "Has …" with Show, not "Edited
  by hand … · Reset to automatic": there is no reset of everything at once. (6) "Show what's overridden" (dimming the
  rest) isn't built. (7) Joints are selectable with the tools hidden too (joined tracks are simple mode's).
  Speed, 150 tracks (Chrome, this machine, a third with a cut and a third with a stretch): the
  mouse-move handler while hovering 0.2 to 0.3 ms before, 0.3 to 0.4 after (the one hit test also looks for a
  track's end and a table's name under the pointer, which the pointer's shape didn't go by before; with nothing
  near, a track is looked for once); while dragging a track 0.2 to 0.4 ms before, 0.2 to 0.3 after; a redraw 5 to 7
  ms before and after (the machine was busy: the redraw alone read 4 to 11 ms from run to run).
- **S5a is built: sleepers and ballast by hand, sleepers shared across tracks, tracks accepted as running over each
  other.** `DRoute.sleeperEdits[] = { at, add?, off?, move?, left?, right?, turn?: 'square', studs?: false }` (studs
  from the track's start; an edit is of the sleeper the app lays nearest `at`, within half the spacing). Pure part
  `src/app/sleeperedits.ts`: `cleanSleeperEdits` (readDesign), `planSleepers` (the sleepers as laid, the plan's and the
  build's: `geom/handsleepers.ts laySleepers`), `sleeperProblem` (the doc's refusals: whole studs on a baseplate-lined
  underside, between the end connectors, not on each other, not under a blade's moving length, "The rails would span 9
  studs here: 6 at most", `SPAN_MAX`), reverse / mirror / split / join / follow a reshape, `sleeperWarnings` (edits on
  ballast or a solid bed aren't made: said; an edit no sleeper is near: said). `Design.expert.shared[] = { routes, from,
  to }`: the first track's sleepers carried across the others from `from` to `to` (whole studs along it), which have
  none of their own there; the tracks are one part (`partsOf`). Ballast: `ballastLeftStuds` / `ballastRightStuds` (0 to
  8, default 1: 0 is no wider than the sleepers, so never narrower) and `ballastEnds` ('square' | 'stepped' round a
  buffer stop), design-wide and per track or stretch (`PART_KEYS`); "none under a stretch" is S1b's stretch with
  Ballast: None. `Design.expert.accept[] = { routes: [a, b], what: 'over' }` (accept.ts): a pair of tracks meant to run
  closer than their sleepers (section 4c), not warned of, marked on the plan and listed in the Trackwork panel
  ("I mean this: don't warn" / "Warn of it again"). Build: `Route.hand` (route.ts: the edits in mm along the drawn route,
  `subHand` for a piece of it), laid in `crossingPiece` (a sleeper with a shape of its own is built as a tie); a switch
  whose routes have any is built as a network piece. Editor: the card's **Sleepers** section (each edit's controls and
  Reset this sleeper, Add a sleeper… then a click, Automatic sleepers, Shared with the track beside), Clicks pick:
  Sleepers (click one, drag it along, Delete; Everything doesn't take them: they lie all along a track), the edited ones
  orange on the plan; the ballast rows in Bed and underside. Templates (Features): 'Sleepers edited by hand', 'Double
  track on shared sleepers', 'Siding on ballast wider on one side, stepped round its buffer stop'; (TrixBrix sets, the
  section 4c pieces) 'Switch R40 left|right to a parallel track', 'Yard R40, two tracks, left|right', 'Three-way R40
  to three parallel tracks' (the left-hand ones and the three-way with Track 2 and Track 3 accepted: the maker's set lays
  the parallel curve 0.7 studs over the end of the switch's branch). Tests: test/sleeperedits.test.ts (pure),
  test/sleeperedits-build.test.ts (each edit where it says in the part, reset byte-identical, made twice = once,
  lengths, a curve's square sleeper, shared sleepers one part, ballast each side and stepped ends). Identical when
  unused: every part's STL sha1 over all 329 templates and the 38 saved designs (test/fixtures/designs and complex)
  against main 922e27b: 367 the same, 0 different (2026-11-11).
- **How S5a differs from sections 2 and 4:** (1) studs on or off per sleeper is an edit of the sleeper (`studs:
  false`), not a setting. (2) The compact R40 corner (section 4c): its faults (parts 7 to 61 mm3 in each other, rail nubs, studs run into)
  were in the composed design, not the build: each piece was placed 0.4 to 0.95 studs off the end it joins, so ends
  that should meet lay over each other. Placed on from the end it joins, every joint exact (the switches then on whole
  studs), it goes together as plain trackwork, with no pairs to accept: templates 'Compact corner R40 left|right'
  (2026-11-12, templates-ref1.ts). (3) `accept` is per pair of
  tracks, not per place: a set that runs two tracks close twice is accepted at both.
- **S5b is built: rails, frogs, guard and check rails by hand.** `DRoute.railEdits = { gaps?, guards?, checks?, ends? }`
  (src/app/railedits.ts; studs from the track's start, left and right facing from it): `gaps[] = { at, side: 'left' |
  'right' | 'both', w? }` (a cut through the rail down to the bed's top, 0.5 to 3 mm, default 1: `Route.hand.gaps`, cut
  with the flangeway cuts, `grooveCuts`); `guards[] = { from, to, side?, gap? }` (guard rails along a stretch, inside one
  rail or both, pointed at each end inside the track, each its own gap 0.32 to 2 studs: `ExtraRails.guardOn`, laid by
  extrarails.ts; a track with guard rails all along keeps those); `checks[] = { from, to, side }` (a check rail added by
  hand inside the rail on its side at the design's flangeway: put with the solver's, `handChecks` in build.ts, so it
  flares as theirs do and is in the Trackwork panel); `ends: 'square'` (the track's rail ends at a cut get no tongue: the
  cutter's `noTongue`). Frogs, by place in `Design.trackwork.groove` beside the ends that were there: `open` (an open
  frog: the cut down to the bed all along it) and `through` (that rail runs through, uncut: kept out of the other route's
  flangeway, `CrossingExtras.keeps`; warned, "wheels on T2 can't pass there"; at points the piece is built as a network
  piece, whose rails are cut by the bands). The nose and wing lengths are the cut's two ends (`d0`, `d1`, there before).
  Refused (`railProblem`): a gap off the track or within a stud of its ends, a rail past the track's end, a guard rail's
  gap under 2.5 mm ("Wheels need 2.5 mm"), guard rails with dual gauge; warned (`railWarnings`): a gap on a curve under
  R40 with no check rail opposite. The app puts no joint of its own (Long track cut into: Track pieces) inside a guard
  rail's point or along a hand check rail (2 studs either side: planSections' `busy`), and a point that still runs over
  a joint is cut back there as the rails are; studs keep a flare's width clear of hand check rails. A long straight
  built in equal lengths keeps its gaps and check rails. Editor: the card's **Rails** section (a row per gap, guard rail stretch and check
  rail, with ✕ and Add; Rail ends; Rails as laid), the frog rows' Open frog and The rail runs through (expert tools
  shown), each edit orange on the plan. Template (Features): 'Rails edited by hand'. Tests: test/railedits.test.ts,
  test/rail-edits-build.test.ts.
  Identical when unused: the S5b and S5c tree against main 922e27b, every part's STL sha1 over the 367 templates and
  saved designs there: 367 the same, 0 different (S5c's code acts only with its own edits set).
- **S5c is built: points of their own.** Per points set, by its toe in `Design.trackwork.points`: `bladeStyle` and
  `blades` (1 or 2) over the design's, with blades on top (such points are built as a network piece, which plans each
  set with its own: network.ts `p0`); per lever in `trackwork.throw`: `throwShift` (the throw bar moved along, whole
  studs, -5 to 5; set by hand, the app no longer moves it to clear other track). Blade length and heel are "Blades
  lengthened" (`heel`, there before: the blades can't be shorter than worked out, their heels where the rails are just
  far enough apart); lever side and place are the lever's edits (there before). readDesign keeps only the values these
  take (under 4 studs' gauge, two moving blades are on one plate, on one pin: switch/base.ts joinedPoints). Editor: the Trackwork panel's points rows (Blade shape, Moving blades, each "As the design: …" first, greyed
  with why) and lever rows (Throw bar moved along), with the expert tools shown. Template (Features): 'Crossover with
  points of their own'. Test: test/points-own-build.test.ts.
- **Levers in housings at the corners (2026-11-12):** `trackwork.throw[key].leverAt` (studs along the points from
  where the routes part; less than the throw bar's, back toward the track's end): the lever in a housing there, not
  beside the throw bar (blades on top; not with a bracket or a switch stand). The slider's end has a tab in place of
  its fork; a flat tie-rod (part `…-throw-rod`) runs from it along outside the sleepers' ends in a raised run, inside
  the lever's ears, then across between them to the slider's old fork for the lever's tip. The rod goes in after the
  slider, from above, and prints flat. Where the lever would be in a train's way there and nothing clears it, it goes
  beside its throw bar after all (network.ts placeLever). Templates: 'Double slip R104 left/right' (and their kits) and
  'Double slip (22.5°)', as Aaron's reference photo has them; not offered in the editor yet. Shape check: only those
  five templates change.
- **A set's own mechanism (2026-11-12):** `trackwork.points[key].mech` ('tines' | 'plates'; not a three-way's):
  the Trackwork panel's "Mechanism, these points" ("As the design: …" first; the blade choices go by the set's own
  mechanism). Such a design is a network piece; the set is planned and built with its own mechanism (network.ts
  `p0`), so its bed, pockets, arm, channel and the hollow under its arm are that mechanism's, the region round it the
  same as in a design all of that mechanism. The cuts keep clear of each set by its own mechanism (build.ts: a set on
  tines among blades on top, the whole set; one with blades on top in a tines design, its tunnel, arm and pins as
  well as the tines design's whole-set keep-out). What S5c found on CI (a tines throw "can't slide into its tunnel,
  sits 1 mm in the track, isn't floored") was the assembled check judging every set by the design's mechanism;
  putTogether now judges each set by its own (its blades turn on pins: blades on top). Test: test/set-mech.test.ts.
- **Section 10, as built:** every recommendation taken: (1) no stored mode, one Expert tools switch; (2) connections
  derived, Alt to move one alone, `expert.apart`; (3) tracks that are one part share the first one's part settings, with
  a warning; (4) a cut across a track is an ordinary track end; (5) radii under R24 are a geometry job for everyone; (6)
  gauge where it is, and the design default → this track pattern for the rest (S5c puts the per-set points settings on
  the points' own rows, as recommended).
- **A track with its own settings that runs up to points (2026-11-17).** Built apart from points that begin on its
  end (a wye's or a switch's toe), a track's end connector had no room: the points' stock rails and bed ran through
  the joint (75 mm3 of the two parts in each other, studs run into). Now its last `TOE_STUB` (4) studs there are a
  piece with none of its own part settings, one part with the points, and its own start an ordinary track end before
  them. Pure: `overrides.ts toeEnds` (at a track's end: joined on in line, and two other tracks' ends within
  `TOE_NEAR`, 3 studs, both leaving the other way: the points' own tracks aren't it), `stretches.ts expandStretches`
  (the piece cut off as a stretch is, only where the track's settings differ from the points' tracks'; `Stretched.toe`),
  `partsOf` (a track under `TOE_STUB + TOE_LEFT`, 8 studs, at a toe is one part with the points, which share settings
  as any part: the first with its own wins, said by name; and the track before a stub isn't taken into the points'
  part by the lever's reach). The card's Bed and underside says it. With none of its own, or the points' own
  settings, the design is passed on as it is. Template (Features): 'Wye, the line into it on a solid bed'. Tests: in
  test/overrides.test.ts and test/overrides-build.test.ts.
- **More of a track's own (2026-11-17).** `PART_KEYS` gains the rest of what a part is made with: `checkRailLen`
  (kept in mm, shown in studs: `OWN_SCALE`), `checkRailW`, `checkRailFlare`, `flangeway`, `flangewayDepth`,
  `bufferStyle`, `bufferPostPlates`, `bufferBeamBottom`, `bufferBeamTop`, `bufferPinHoles`, `raisedOn`, `labelText`,
  `labelSize`, `labelGauge`, `labelParts` (on or off: `OWN_CHECKS`; text: `OWN_TEXTS`, 40 characters). The build needed
  nothing: a group is built with its own options. The card shows each in the section it's about (cardsections.ts `moreGroups`; till 2026-12-21 a section
  More of its own): check rails and flangeways in Rails; buffer stops in Ends, with a buffer stop at an end; raised
  track's stands in Height and grade, with a height; Labels, one line where the underside isn't flat). A stretch keeps the bed's settings only (`BED_KEYS`). Buffer stops
  are per track, not per end.
- **The editor's leftovers (2026-11-17).** (1) **By hand only**: a button at the top of the legend (expert
  tools shown; `btd-dim-plain`; not a row of its own: the legend is tall enough): every track with nothing by hand under a veil of the plan's colour (`items.ts
  handTracks`: a track's own cuts, settings, stretches, sleepers, rails; trackwork edits on it or between it and
  another; taken apart; accepted; a cut path's tracks). (2) **Clicks pick: Rail gaps, guard and check rails**: the
  item kind `rail` (route, what: gap | guard | check, k): `hitItems` (a gap where its bar is, on its rail's side; a
  stretch of rail all along it), `railedits.ts moveRailEdit` (a gap by quarter studs, a stretch by whole studs as long
  as it was; held in `railProblem`'s words), drag, arrow keys, Delete, Esc, its card (where it is, to type).
  Everything doesn't take them, as it doesn't take sleepers. (3) Cut keep-outs are shown while a path is selected or
  dragged, not only while one is drawn. Each by touch too (the touch smoke test's last step).
- **Next:** a track end cut along a line that isn't square to it (the kits' modules alone, so a base and its
  detach 1 mate); the bed rooted in its end connectors (branch `bed-rooting`: each design it changes traced); buffer
  stop settings per end; the double track's budget from CI's log.
- **Several cuts at once (2026-11-18).** Cuts across tracks and cut paths can be selected several together
  (`canvas.ts selAlso`, beside `selItem`; `items.ts BoxItem`): with **Clicks pick: Cuts and cut paths** a box dragged
  out on empty ground takes the cuts and paths it touches (`itemsInBox`; with Everything or Tracks the box takes
  tracks and tables, as ever; Shift adds to the ones selected); Shift+click on a cut adds it or takes it out. By touch:
  a finger held still on empty ground, then dragged, is the box (as for tracks); a finger held on a cut adds it or
  takes it out. Together they are dragged (press one of them: `multiDrag`), moved by the arrow keys and taken out
  (Delete, the bar's Delete, the card's "Delete 3"): a cut goes along its own track by whole studs, as far as the move
  points along it there (`moveCuts`), a path over the stud grid; all of them or none (where one can't go, why is said
  and they stay; let go there, they go back). One undo step each. A click on one of several, not dragged, selects it
  alone; Esc lets go. Only these two kinds: stretches, sleepers and rail edits are still one at a time. Tests:
  test/items.test.ts (several cuts at once), a step each in the browser and touch smoke tests.
- **Traps.** The editor: an item goes by its track's and its own place in their lists, so whatever changes those lists
  without `setSelection` (which lets go of it) must let go of it itself (`canvas.selectItem(undefined)`: the card's ✕
  on a cut or a stretch, Delete on a card). `updateSelbar` and `renderTrackwork` are set up after the first `render()`
  and `changed()`: they're called from there only once `selbarReady` / `twReady` say so (their `let`s aren't there
  yet before). A press past a track's end is no further along than its end by `nearestAlong`: a drag that must say
  "the track ends here" goes by `alongBeyond`. The expert steps of the browser smoke test set `btd-expert` (the tools
  are hidden to start with): a new step that clicks a cut or a stretch must come after "the Expert tools switch" or
  set it. S4: the plan's marks (flangeway cuts, check rails, points) are of the last build that came back, and a
  press on one of their ends is taken before a press on a track's end: right after a drag the marks can still be those
  of the middle of it, so the browser smoke test waits for nothing of them to be within 2 studs of a joint before it
  clicks it (CI is slow enough to show it; here it never did). A branch's joint is under its points' mark for the
  same reason: the two tracks selected offer Take apart instead. Lengthening a track past a neighbour on its end
  with Alt leaves the neighbour's end on the track's side: still a joint (they touch), so nothing is said to open.
  `apart` goes by route names: anything that renames, splits or merges routes must say so (`renameApart`,
  `splitApart`). S1: a track's own is read only through overrides.ts (never `r.own` in the build): `hasPartOwn` decides
  the path, and the group's sub-design has no part own left on its tracks. A lever beside points is placed clear only
  of its own group's tracks, so a track within a lever's reach of points or a crossing is made one part with them
  (`LEVER_REACH`: the reach of network.ts `nearby`; keep the two in step). Two tracks with a short one joined on between
  them are near each other only along the line (`viaOne`): not one part. The tests' defaults are not the app's (test/setup-defaults.ts: `splitTrack: 'bed'`): a template with
  hand cuts must say `splitTrack: 'lengths'` or every test build warns that hand cuts aren't made. Cuts are kept off
  the solver's `Route` on purpose (section 7). An automatic joint within 2 studs of a hand cut is left out
  (`HAND_CLEAR`), so "Keep the cuts it has now" on a track that already has hand cuts keeps exactly the parts it has.
  Cut paths: a part's file must not depend on cuts elsewhere in its piece (tested: a path moved leaves the far
  parts' bytes alone), so in `cutOnPaths` every part is `whole piece ∩ its outline in plan` (the outline worked out
  from the paths) and every path's joints are worked out once on the whole piece: cut one after another, each from
  the last, a far cut changed the triangles of long faces, and the joints came out a hair off. A path's end in a gap
  between sleepers or tracks is not "inside" the part: the cut is carried straight on, and is refused if that runs
  into the same part again. No joint is put within 10 mm of where another path meets or crosses the cut (`GAP`), or
  the later cut would slice the earlier one's peg. A track end's connector has a tab that reaches across the centre
  line: a centre-line cut through the end takes its far half off as a loose bit, so small bits a cut takes off
  another part's body are put back on it at the end (the cut goes round them); a real support (a loose bit the
  piece had before) is told apart by size and place. On sleepers a lone switch's base has no bed between the
  sleepers, so a path there gets rail tongues where rails cross it (not beside the blades), and a peg and clip only
  where it runs on a sleeper, between its studs: elsewhere the parts are held by the baseplate (in a section, `bedAt` keeps the bed along the path's runs, as for the app's own cuts).
  Studs on a branch's slanted sleepers follow the track, not the grid, so a path on a grid line can graze one:
  `cutOnPaths` gives every stud it finds in a path's way (`findStuds`) whole to the side its middle is on and takes
  the cut round it. **Put right 2026-11-12 (src/geom/studs.ts: a stud's middle is now its outline's box's; test/studs-found.test.ts). It was:** on 'Modular triple crossover R40' the only across line 2 studs clear of both
  frogs (17 studs along) cuts three studs on the branches' slanted sleepers, at 4.22, 16.74; 7.75, 17.10 and -8.25,
  17.10 (studs): each a whole stud in the piece, its middle 0.8 to 2.1 mm off the line, that `findStuds` doesn't
  list, so `cutOnPaths` doesn't take the cut round it. Why: its outline at mid-height has 50 points, not 48 (two
  more on one side, where another solid's edge meets its wall), and `findStuds` takes the middle as the mean of the
  points: 0.08 to 0.10 mm off, so the furthest point is 0.10 to 0.12 mm off the stud's radius, over the 0.08 allowed
  (about the outline's box's middle: 0.021). To see it: the template with `splitTrack: 'lengths'` and
  `expert: { cutPaths: [{ id: 'c1', pts: [[-24, 17], [24, 17]] }] }`: studsCut (test/cutpaths.shared.ts) says "track3:
  a stud is cut at -8.25, 17.00", "… 7.75, 17.00", "track4: … 4.22, 17.00". The same would leave such a stud to be
  taken off by `wholeStuds` at the app's own cuts. With that put right the template still keeps its `KNOWN` pin until
  it's cut along its tracks too: the two sections that cut leaves are 320 and 352 mm wide.
  A peg's socket beside a stud still follows the standing
  rule (Studs a cut goes through). The tests: no arc of a stud's circle ends on a cut face (every design with cut
  paths, in `goesTogether`), and the switch template has as many whole studs with its paths as without. A single switch is not built by
  `sectioned` but by `buildSwitches`: both take hand paths. LEGO-style tubes under a plate sit on grid corners, so a
  grid-line cut passes through tube walls (as the app's own stepped cuts always have); studs, and the studs of a
  plate below, are at cell middles, 4 mm clear.
  `cutOnPaths` asks of a part's plan only what's beside the path (does it run through, does it end inside): the plan is
  taken in within `NEAR` of the path before it's offset; offsetting the whole plan of a big piece cost 8 to 20 s of
  the three-track crossover's 59 (31 now; test/templates-crossover3.test.ts holds the paths to 1.3 times the build
  without them).
  `followHandCuts` goes by `DRoute` object identity between finished actions: anything that swaps the design's route
  objects without calling `replaced()` or `changed(true)` loses the follow for that one action (not the cuts).

## 12. The editor on a tablet (UI stages 0 to 2, 2026-11-20)

From the audit and proposal of 2026-11-19 (in Trilium: "Expert mode: UI and place-everything proposal"): stage 0
touch and marker fixes, stage 1 one inspector and layer chips, stage 2 the app's trackwork tapped on the plan. Stages
3 to 7 (one rail at a time, things made off a track, one blade, connectors and labels, ballast edges) wait for
Aaron's answers and need build work.

- **Stage 0 is built.** A finger reaches a marker 22 px away (a 44 px target) only while the Pick list is on its
  layer (`items.ts tapReach`); with Everything a tap beside a marker still takes the track under it (tested in
  test/items.test.ts and scripts/touch-smoke.mts). On a touch screen the marks are drawn 1.6 times as big (joints,
  open ends, points, check rail and flangeway ends, cut path corners, stretch ends), as the route's handles were; the
  check rail and flangeway ends are drawn zoomed out too while Points, levers, check rails is picked. Cuts by hand,
  cut paths and the cuts where tracks join have a colour of their own (`--c-cut`, purple), not the flangeway cuts'
  red; check rails take `--c-check` (lighter in the dark theme); the legend has rows, with the expert tools shown, for cuts by
  hand and for sleepers and rails by hand. The selection bar, with an item selected, has arrows (a stud, as the arrow
  keys) and Done; the hints for a finger point at them, not at keys. Panel controls, the legend's and the bars' are
  44 px on a touch screen; the selection bar is one row that scrolls sideways; the legend starts folded on a touch
  screen. A straight's card has no bank rows; a sleeper's fields say their range and default.
- **Stage 1 is built: one inspector and layer chips.** The selected cut, cut path, stretch, sleeper, rail edit or
  joint has its card (`#itemcard`) as a sheet over the foot of the 3D view, the plan's width, so the plan keeps its
  room (D1 as recommended; its drawback: it covers the foot of the 3D view while something is selected, Done puts it away). The same parts for every kind (`inspectorFinish` in main.ts): its name, a line saying
  whether it's made by hand, edited by hand or the app's, its numbers each with − and + (a step, held to its range),
  then its buttons and Done. With the expert tools shown, chips across the top of the plan pick what a tap takes (the
  Pick list's choices, a word each: `items.ts PICK_CHIPS`; D2 as recommended); a chip also goes to Select. The chips stop short of the legend (its width is the CSS variable `--legend-w`). On a touch
  screen the legend's Pick list is away (the chips do it); with a mouse it stays, kept the same as the chips.
- **Stage 2 is built: the app's trackwork tapped on the plan.** `Item` has `{ kind: 'tw', tw, key }` (points, a lever
  and its throw bar, a check rail, a flangeway cut), in the layer Points, levers, check rails. With the expert tools, a
  tap on points, a lever, a check rail's or flangeway cut's end (or anywhere along either: `canvas.twBodyAt`) selects
  it instead of taking points out; a drag still moves it as before. Its card is the Trackwork panel's controls for it
  (`drawTrackwork(list, focus, into)`: the panel drawn with only that item, into the inspector), with Reset this,
  Take out (points, a check rail) and a way to the Trackwork list. Delete takes points or a check rail out; a lever or
  a frog can't be, and says why. The throw bar is moved by its number (whole studs) on the lever's card, not by a
  handle of its own on the plan (the overlay doesn't say where it is).
- **Stage 3 (one rail at a time) is built.** Aaron's answers (2026-11-20): D3 supports, the throw mechanism's inner
  parts and the anti-stud tubes stay automatic; D4 a rail or sleeper added joins the part it sits on or touches; D5
  stages 3 to 7 in order; D6 an automatic item is the user's on its first change, Reset gives it back.
  `RailEdits.out: { side, from, to }[]` (railedits.ts; studs along the track, whole studs or the track's end): the
  stretches of one running rail taken out. What's left of a rail is its pieces (`railPieces`); every edit of a piece is
  a change of its side's stretches: `setRailPiece` (an end longer or shorter, held a stud from the next piece and to the
  track, a piece a stud long at least), `slideRailPiece`, `cutOutOfPiece` (2 studs out of its middle by default),
  `deleteRailPiece`, `resetRailSide`; turned, mirrored, split, joined and reshaped as the other rail edits are. Build:
  `RouteHand.outs` (mm along the drawn route, -1 left, 1 right; `subHand` keeps those over a part's stretch) cut as a
  gap is, the rail's whole width above the bed's top along the stretch (build.ts, with the gaps), and taken out to the
  track's end, the rail's stub in its end connector too (6 mm on, else it's left loose: found by the assembled check):
  the bed, the other rail and the studs are untouched, nothing to print over air. Editor: `Item { kind: 'run', route, side, k, out? }`
  in the Rails layer (the chip "Rails, one at a time"; Everything doesn't take them): a tap on a running rail selects
  that piece of it (`hitItems runsOf`), drawn orange with a round handle at each end; an end dragged makes it longer
  or shorter, the rail dragged slides it, the arrow keys too; its card has From and To, Cut 2 studs out of the middle,
  Delete, Reset the left/right rail. A stretch taken out is drawn as a dashed break in the rail; tapped, its card
  types where, or Put the rail back. Template (Features): 'Rails taken out one at a time' (also in
  test/union-order.test.ts). Tests: test/railruns.test.ts (pure), test/rail-runs-build.test.ts (no rail where it's
  taken out, the other rail and the bed whole, across a cut between parts, put back byte for byte), the touch smoke.
- **Stage 4 (made from nothing) is built.** `Design.expert.free: FreeItem[]` (freeparts.ts): a rail laid by hand
  (`{ id, kind: 'rail', a, b }`, its centre line, studs on the plan, 2 to 200 long) or a sleeper (`{ id, kind:
  'sleeper', at, heading, len, w? }`), on a track or off one; `cleanFree` in readDesign. Build (build.ts): `freeSolids`
  (a rail is RAIL_PROFILE swept from a to b, standing on the floor as the track's own rails do; a sleeper the plate's
  height), and as a part is baked (`withFree`, from `bake` and `add`): its share of each, over its outline, from 2.2 mm
  up (above the underside's 2 mm hollow, so the anti-studs stay as they are), and what of one lies off every track's band
  (`trackBands`) and touches this part only, its whole height, standing on the bed (no supports), run 0.3 mm into the
  part (D4: a rail across a track with its ends past the sleepers is all that track's part). In a gap between the
  part's own sleepers it's the part's too (`ownBand`), with room for the baseplate's studs under it. Past the track's sides, or off
  it, on the baseplate (no ballast), it has an underside of its own (`onStuds`): a sleeper hollow with its tubes, a rail
  with the studs' room out of its foot. What's left, off every
  part or touching two tracks' parts, is a part of its own each piece (but a scrap beside a joint, `freeLeftovers` in buildAll, lying on the bed:
  `free-f1`, `free-f1-2`). In every part's key (copt.free) only when there are some: designs without are built and keyed
  as before. Editor: `Item { kind: 'free', id }`, picked with Rails (a rail) or Sleepers (a sleeper); + Rail (press
  where it starts, drag to where it ends; a tap lays 8 studs) and + Sleeper (a tap; across the track there if it's on
  one) beside the chips; dragged whole by whole studs (a sleeper by half studs), a rail by its round ends; its card:
  where it is, Delete. Over a part's studs: those studs taken off whole (findStuds), none stood there after a cut;
  where it crosses a track's own running rail it gives way to it (4 mm either side), so a joint's rail tongue is the
  track's alone. On a track that's cut into parts it joins the section before it's cut (sectioned, buildBody), and the
  app puts no joint within 2 studs of it (RouteHand.busy, sections.ts); a hand cut there isn't made and is said ("a rail
  or sleeper laid by hand lies across it there"), never two parts in each other. Template (Features): 'Rails and
  sleepers laid by hand' (in the union-order test). Tests: test/free-pieces.test.ts, test/free-parts-build.test.ts, the
  touch smoke. And the selection bar lets a press through beside its buttons (pointer-events), so a thing selected
  under it is still pressed and dragged (the touch smoke does it).
- **Stage 5 (one blade at a time) is built.** Mapped first: a set's machinery (switch/context.ts pointsSet) works out
  one heel for both blades (`sHeel`, lengthened by the set's `heelShift`); on spring tines both blades turn about one
  pivot, with blades on top each blade has its own plate and pin (base.ts fdbLayout `blade(b)`), and narrow gauge has
  both on one plate (`joinedPoints`, #80). Now `Trackwork.points[key].bladeHeel: [mm, mm]` (0 to 64 each; blade 0 is
  the first route's rail at -G, part `points-a`; 1 the second's, `points-b`): with blades on top and two moving blades
  on their own plates, pointsSet gives each blade its own heel (`heels`), and every place a blade's own length counts
  goes by `heelOf(v, b)`: its plate's layout and pin (fdbLayout), its plate and part (fdbPlate2d, fdbBladePart, the
  prototype undercut), the rails it replaces from its heel on (the closure rail's start), its notches where other
  track crosses it, its cut. Where the machinery doesn't give a blade its own (both on one plate, narrow gauge: still
  two blades, as Aaron asked; on spring tines; a three-way; a single-point switch's fixed blade) nothing changes, and the
  card says why. Its shape (sprung, rigid, realistic) stays the set's: the two blades share the slider and the
  hold-down lip (a default; one per blade would split the plate builder by blade). The build puts each blade's line,
  toe to heel, on the points' overlay item (`blades`, and `fixed`, `joined`), set in build.ts's `lever` hook. Editor:
  `Item { kind: 'tw', tw: 'points', key, blade }`, picked with Points along a blade (`canvas.bladeAt`; the blades drawn
  thin while Points is picked), drawn orange with a round handle at its heel to drag it longer (`setBladeHeel`, by
  quarter studs); its card: Longer than worked out (0 to 8 studs), This blade (moves with the other / moves alone / fixed:
  `blades` 1 and `single`, the curved blade worked out from the lines), Reset this blade, The points' own card.
  A lengthened blade's plate reaches past where the points were worked out to end, over the track's own bed: no stud of
  the track's stands under it wherever it swings (network.ts `studsAlsoOff`, read by crossing.ts beside its other stud
  rules; the switch base's own long-tie, tie, lead and end studs the same, base.ts `bladePlates`), the points' own bed
  runs on past its pin (pointsEndY), and no joint of the app's is put within it (build.ts: the solver's spans lengthened
  by it for planSections). Template (Features): 'Points, one blade longer' (in the union-order test). Tests:
  test/blades-own-build.test.ts, the touch smoke.
- **Stage 6 (connectors and labels as things of their own) is built.** End connectors (connectors.ts): each track's own
  ends and each joint where its track is cut into parts (its hand cuts, and the app's own: `Overlay.joints`, on each
  track by handcuts.ts `jointsOnAll`), as `Item { kind: 'conn', route, end? | at?, auto? }` in the layer Connectors
  (its own chip; Everything doesn't take them). What each is: an end connector with its rail tongues and its peg and
  clip, one with rail tongues only, or (a track's end joined to nothing) a buffer stop. Kept as a track end's own
  `startEnd` / `endEnd` (`'peg'`, `'nopeg'` beside `'connector'` and `'buffer'`: they go with the track when it's turned,
  split or joined, as a buffer stop does; set on a joined end, the end it meets is set too) and a hand cut's in
  `DRoute.cutJoints: { at, kind }[]` (carried when its cut moves: `carryCutJoints`, from main.ts changed; turned, split
  and joined with the cuts). The build is told where (`pegEnds`, as `bufferEnds`): crossing.ts gives each end its own
  peg and clip by where it is (`o.pegs`), and no coupler supports under an end without them; every other end as ever.
  A joint is dragged along its track by whole studs (or typed, or the arrow keys); the first change of one of the app's
  makes the track's joints its own where they are (`keepJoints`: its hand cuts, Only these; D6), so the others don't
  move; Delete takes a joint out only where the part left fits the print bed (`stretchFitsBed`, said otherwise); + Joint
  adds one with a tap on a track, on a whole stud (2 studs from its ends and other joints, as a hand cut). A track's own
  end moves with its track and can't be deleted (said). Only with Long track cut into: Track pieces (else locked, with
  why). Labels (labelitems.ts): `Design.expert.labels: { id, at, heading, text?, cap?, off? }[]`, as `Item { kind:
  'label', id? | part? }` in the layer Labels. The build says where each part's label went (`Overlay.labels`, from
  labels.ts `labelCut`'s `where`, carried with a part's baked data through the jobs); the app's are tapped there, and
  become placed by hand on their first change (dragged by half studs, or its text, capitals' height (2.5 to 6 mm, as
  big as fits by default) or way typed). One placed by hand is engraved where it is under the part its middle is over
  (labels.ts `labelCutAt`: one line, mirrored to read from below, only where all of it is over solid underside; else
  not, and said) instead of the app's; one taken off (`off`) leaves that part without. Only on a flat underside (said,
  greyed). Tests: test/connectors-labels.test.ts, test/connectors-labels-build.test.ts, the touch smoke.
- **Stage 7 (ballast edges and stud-off areas as things of their own) is built.** Ballast edges (ballastedges.ts): each
  side of each piece of track on ballast (the track before, between and after its stretches, and each stretch), as
  `Item { kind: 'ballast', route, side, k? }` in the layer Ballast (its own chip; Everything doesn't take them: they lie
  all along a track). An edge is the settings it was already: `ballastLeftStuds` / `ballastRightStuds` (0 to 8 studs past
  the sleepers, default 1; 0 is level with the sleepers' ends, never narrower) on the track (`DRoute.own`) or on a stretch
  (`DRoute.stretches[k].own`), so the build is as it was: nothing new to build. Drag it out (wider) or in (narrower) by
  whole studs, or + and − on its card, or an arrow key pointing out or in; the first change makes it the track's or the
  stretch's own (D6). Change it over a stretch only: a stretch made round where it was tapped (8 studs, its ends typed
  after; `edgeStretch`, kept 2 studs from the track's ends and the stretches there), a piece of its own as every stretch is
  (an ordinary track end each side). Its shape at a buffer stop (`ballastEnds`: Square, Stepped round the stop; both sides
  at once) is the one edge shape the app has: chosen only where its stretch of track ends in a buffer stop, else greyed
  with why. Reset (and Delete) gives back what's over it; a stretch left with nothing of its own is taken away (it only
  cut the track). Stud-off areas (studsoff.ts): `Design.expert.studsOff: { id, x0, y0, x1, y1 }[]`, whole studs on the
  plan, 1 to 64 a side, as `Item { kind: 'studsoff', id }` in the layer Studs (its chip); + Studs off adds one 2 by 2 with a tap,
  dragged whole or by a corner (each to the whole stud nearest; held at 1 and 64, and why), typed on its card, Delete.
  Never cut through a stud: its sides are between studs, and the build (crossing.ts `o.studsOff`, `handOff`) leaves out
  each stud whose middle is inside, whole: the bed's, the sleepers' and ties', an end connector's row, a short piece's
  one row, the points' late studs (`after`). A switch an area is over is built as a network piece (build.ts
  `offOnSwitch`), whose studs come through the same place. Left as they are: the studs that hold a layered points' lid
  on, a buffer stop's posts' tops (parts of a mechanism, D3). The app's own areas are shown (grey) and tapped as
  `Item { kind: 'studsoff', app: key }`: each built points set's room for its moving parts, from the build's plan (the
  blades' no-cut band along both routes, toe to past the heel, out past the stock rails: `Overlay.cutting.no.blades`;
  the lever's arm as built, `throw` items' `pts`). They can't be taken away, moved or made smaller (said, plainly; the
  bar has no Delete or arrows for one); Clear more round it adds one by hand over its box and a stud round it. Areas
  stay where they are on the plan when a track is moved (as labels and things laid by hand). Parts stay printable as
  they were: only whole studs go. Template (Features): 'Ballast edges and stud-off areas by hand' (in the union-order
  test). Tests: test/ballast-studsoff.test.ts, test/ballast-studsoff-build.test.ts (16 studs off take 16 times one's
  volume, the other part and the area taken away byte for byte, an area over a switch, an edge 2 studs wider is 16 mm
  wider, reset byte for byte), the touch smoke.
