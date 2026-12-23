// Every setting's example: a design where it does something, the values to show (each choice; a number at its default
// and another; on and off), what to picture and from where. The settings' pictures are made from these
// (scripts/option-pictures.mts), and a test (settings.test.ts) builds each one, value by value, to check the setting
// changes what's built, isn't greyed out there, and has its help.
import { type Design, TEMPLATES } from '../src/app/design';

/** A built piece, as the pictures need it. */
export type P = { name: string; positions: Float32Array; lego?: { shop?: string }[] };
/** r: the camera's distance (mm, for close-ups); else dist: times the model's size (the whole model in view). One camera for all a setting's values. */
export type Cam = { dir: string; r?: number; dist?: number; at?: (ps: P[]) => [number, number, number] };
/** One picture of each value: what of it, how laid out, and from where. */
export interface View {
  /** what it shows, said under it */
  cap?: string;
  cam: Cam;
  /** only the pieces whose names match */
  pick?: RegExp;
  /** each part after the first moved this far along y (mm; less than 0: back), so the joints between them show */
  explode?: number;
  /** each part after the first moved up this far (mm; less than 0: down), so a part sitting in another shows */
  lift?: number;
  /** every part moved out from the middle by this much of how far out it is (0.1: a tenth) */
  apart?: number;
  /** or each part moved by hand (mm) */
  move?: (p: P, k: number, ps: P[]) => [number, number, number];
  tint?: (p: P, k: number) => string;
  /** cut open at a plane: through [x, y, z], what's on the normal's side taken away */
  clip?: (ps: P[]) => [number, number, number, number, number, number];
  /** heights stretched this many times: a rise of a few mm along a long track */
  zscale?: number;
  /** heights coloured, blue to red, between these two (mm) */
  heat?: [number, number];
  /** what isn't the same with the setting's other value painted orange ('added': only what stands in front of it; 'cut': only what's cut out behind it) */
  mark?: true | 'added' | 'cut';
  /** (from below) what's engraved in the underside orange */
  engraved?: true;
  /** the breakaway supports with it, orange */
  supports?: true;
  /** the baseplates under it, as the design's settings lay them */
  plates?: true;
  /** its biggest part lying on the print bed, instead */
  bed?: true;
  /** another design than the setting's own example */
  base?: Design;
}
export interface OptionSpec extends View {
  key: string;
  /** the values, as the setting shows them (a length in studs where it's set in studs): each gets a picture */
  values: (string | number | boolean)[];
  /** the design (the setting set on it as the settings panel would); printed, not bought, unless it says */
  base: Design;
  /** further views, for what one picture can't show */
  more?: View[];
  /** which view its 3D model shows (0, the first, unless told) */
  model?: number;
  /** two values that build the same here, as they should (Auto picking one side) */
  alike?: [string, string];
  /** why the values build the same in every example found (a setting that does nothing yet): not checked, but listed */
  known?: string;
}

const st = (studs: number, more = {}) => ({ name: 'A', x: 0, y: 0, heading: 0, segs: [{ kind: 'straight' as const, studs }], ...more });
const curve = [{ name: 'C', x: 0, y: 0, heading: 0, segs: [{ kind: 'curve' as const, radius: 40, angle: 45 }] }];
/** Points with no room for a throw: three tracks 9 studs apart, a crossover (R40) from the middle one to the left one. */
const BOXED_TURN = (Math.acos(1 - 9 / 80) * 180) / Math.PI;
export const BOXED_IN = [
  { name: 'Left', x: -9, y: 0, heading: 0, segs: [{ kind: 'straight', studs: 64 }] },
  { name: 'Middle', x: 0, y: 0, heading: 0, segs: [{ kind: 'straight', studs: 64 }] },
  { name: 'Right', x: 9, y: 0, heading: 0, segs: [{ kind: 'straight', studs: 64 }] },
  { name: 'Crossover', x: 0, y: 8, heading: 0, segs: [{ kind: 'curve', radius: 40, angle: BOXED_TURN }, { kind: 'curve', radius: 40, angle: -BOXED_TURN }] }];
const D = (routes: unknown[], options: Record<string, unknown> = {}, more: Record<string, unknown> = {}): Design => ({ version: 1, gaugeStuds: 4, routes, options: { printBedX: 500, printBedY: 500, legoTrack: 'print', ...options }, ...more } as Design);
const box = (ps: P[]) => { const b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]; for (const p of ps) for (let i = 0; i < p.positions.length; i += 3) for (let k = 0; k < 3; k++) { b[k] = Math.min(b[k], p.positions[i + k]); b[k + 3] = Math.max(b[k + 3], p.positions[i + k]); } return b; };
const mid = (ps: P[]): [number, number, number] => { const b = box(ps); return [(b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2]; };
// (a part's cut face, where it starts: its joint)
const faceOf = (ps: P[]): [number, number, number] => { const b = box(ps); return [0, b[1] + 4, 3]; };
// (the gap between the first two parts (the second, nearer, moved 24 mm back): both halves of the joint)
const cutGap = (ps: P[]): [number, number, number] => { const b = box([ps[0]]); return [(b[0] + b[3]) / 2, b[1] - 10, 2]; };
const sw = TEMPLATES['Left switch (LEGO)'].routes;
const toe: Cam = { dir: '1,-0.7,1.1', r: 190, at: () => [4, 44, 6] }, throwCam: Cam = { dir: '1.2,-0.6,1', r: 120, at: () => [34, 28, 8] };
const under: Cam = { dir: '0.6,-0.7,-1', dist: 2.0 }, whole: Cam = { dir: '1,-1.1,0.9', dist: 2.0 }, above: Cam = { dir: '0.15,-0.35,1', dist: 2.1 };
// (layouts that show what a setting does: a crossing for sleepers (its solid middle, sleepers on its arms), a curve
// between straights for where long track is cut and for anything that follows the track)
const cross = TEMPLATES['90° crossing'].routes, cross22 = TEMPLATES['22.5° crossing'].routes;
const bend = [{ name: 'A', x: 0, y: 0, heading: 0, segs: [{ kind: 'straight', studs: 24 }, { kind: 'curve', radius: 40, angle: 90 }, { kind: 'straight', studs: 24 }] }];
const bankedLong = [{ name: 'A', x: 0, y: 0, heading: 0, segs: [{ kind: 'straight', studs: 96 }, { kind: 'curve', radius: 40, angle: 90, bank: 6 }, { kind: 'straight', studs: 96 }] }];
const banked = [{ name: 'A', x: 0, y: 0, heading: 0, segs: [{ kind: 'straight', studs: 48 }, { kind: 'curve', radius: 40, angle: 90, bank: 6 }, { kind: 'straight', studs: 48 }] }];
const raised = [st(32, { monoHeight: 9 })];
const mono = (studs: number, more = {}) => st(studs, { system: 'monorail', ...more });
/** A monorail curve between two straights (R28, a quarter turn: LEGO's long curves). */
const MONO_BEND = [{ name: 'A', x: 0, y: 0, heading: 0, system: 'monorail', segs: [{ kind: 'straight', studs: 8 }, { kind: 'curve', radius: 28, angle: 90 }, { kind: 'straight', studs: 8 }] }];
const bought = (p: P) => (!p.lego ? '7fa3cf' : p.lego.some((l) => l.shop) ? 'b07fe0' : '55b85c');
// (close under a part, where its label is)
const underClose: Cam = { dir: '0.12,-0.2,-1', r: 120, at: (ps) => { const c = mid(ps); return [c[0], c[1], 0]; } };
const label = { ballast: 'ballast', bottomStyle: 'float' };
// (the parts' colours are the pictures' own (option-pictures.mts), unless told; the axle holes' level in a buddy-layer track, mm)
const AXLE_Z = -0.6, MONO_AXLE_Z = 7;
/** A switch's moving parts lifted off it in order, as they go together: the slider first, then the blades, a spring, the lever out to its side. */
const parted = (p: P): [number, number, number] => (/-throw/.test(p.name) ? [0, 0, 14] : /-spring/.test(p.name) ? [0, 0, 50] : /-points/.test(p.name) ? [0, 0, 32] : /-lid/.test(p.name) ? [0, 0, 56] : /-bracket/.test(p.name) ? [26, 0, 0] : /-lever/.test(p.name) ? [26, 0, 26] : [0, 0, 0]);
const APART: View = { cap: 'Its parts, taken apart', cam: { dir: '1,-0.8,0.8', r: 255, at: () => [14, 36, 22] }, move: parted };
/** Looking down on the points' tips, square to the track. */
const tips = (r: number, y = 26): Cam => ({ dir: '0.05,-0.25,1', r, at: () => [0, y, 6] });
/** The end of a track, seen from along it. */
const endOn = (r?: number): Cam => ({ dir: '0.25,-1,0.32', ...(r ? { r, at: (ps: P[]) => { const b = box(ps); return [(b[0] + b[3]) / 2, b[1], 3] as [number, number, number]; } } : { dist: 1.7 }) });

/** (a banked curve's rail tops, level to the highest, mm) */
const BANK_HEAT: [number, number] = [9.7, 15.1];

export const SPECS: OptionSpec[] = [
  // Track
  { key: 'gaugeStuds', values: [4, 6], base: D([st(16)]), cap: 'The same length of each, at the same size', cam: { dir: '0.35,-1,0.9', dist: 2.0 } },
  { key: 'sleepers', values: ['bed', 'sleepers'], base: D([st(16)]), cap: 'Plain track', cam: whole, more: [{ cap: 'Where tracks cross', base: D(cross), cam: { dir: '1,-0.8,1', dist: 2.0 } }] },
  { key: 'sleeperWidthStuds', values: ['2', '1'], base: D([st(16)], { sleepers: 'sleepers' }), cam: whole },
  { key: 'sleeperGapStuds', values: [2, 4], base: D([st(16)], { sleepers: 'sleepers' }), cam: whole },
  { key: 'raisedOn', values: ['printed', 'lego'], base: D(raised, { legoTrack: 'print' }), tint: bought, cam: { dir: '1,-0.9,0.5', dist: 1.9 } },
  { key: 'curveStuds', values: ['grid', 'follow'], base: D(curve, { sleepers: 'bed' }), cap: 'A curve from above', cam: { dir: '0,-0.12,1', r: 300, at: () => [-12, 74, 4] } },
  { key: 'studsFullPitch', values: [false, true], base: D(curve, { sleepers: 'bed', ballast: 'ballast' }), cap: 'A curve from above (orange: studs that stand elsewhere, or not at all, with the other choice)', cam: { dir: '0,-0.12,1', r: 300, at: () => [-12, 74, 4] }, mark: 'added', more: [{ cap: 'Where tracks meet at an angle, from above', base: D(cross22, { sleepers: 'bed', ballast: 'ballast' }), mark: 'added', cam: { dir: '0,-0.15,1', r: 210, at: (ps) => mid(ps) } }] },
  // Ballast
  { key: 'ballast', values: ['none', 'ballast', 'buddy'], base: D([st(16)]), cam: { dir: '1,-1.2,0.6', dist: 2.0 }, more: [{ cap: 'From the end: its layers and height', cam: endOn(150) }] },
  // (expert, stage 5a: the ballast's reach past the sleepers each side, and its end at a buffer stop)
  { key: 'ballastLeftStuds', values: [1, 3], base: D([st(16)], { ballast: 'ballast' }), cap: 'The left side, facing from the track\'s start (orange: where they differ)', cam: { dir: '-0.35,-1,0.8', dist: 2.0 }, mark: true },
  { key: 'ballastRightStuds', values: [1, 0], base: D([st(16)], { ballast: 'ballast' }), cap: 'The right side, facing from the track\'s start (orange: where they differ)', cam: { dir: '0.35,-1,0.8', dist: 2.0 }, mark: true },
  { key: 'ballastEnds', values: ['square', 'stepped'], base: D([st(16, { endEnd: 'buffer' })], { ballast: 'buddy' }), cap: 'Behind the buffer stop', cam: { dir: '0.9,1,0.75', r: 210, at: () => [0, 122, 2] } },
  { key: 'trackBallast', values: ['together', 'apart'], base: D([st(16)], { ballast: 'ballast', legoTrack: 'print' }), cap: 'As it prints: one part, or two', lift: -18, cam: { dir: '1,-1.2,0.6', dist: 2.0 }, more: [{ cap: 'Put together', cam: { dir: '1,-1.2,0.6', dist: 2.0 } }] },
  { key: 'trackFitTol', values: [0.2, 1], base: D([st(8)], { ballast: 'ballast', trackBallast: 'apart', legoTrack: 'print' }), cap: 'From above: the gap between the track (grey) and its seat (blue)', cam: { dir: '0,-0.12,1', r: 62, at: (ps) => { const b = box([ps[0]]); return [b[0] + 26, (b[1] + b[4]) / 2 + 9, 3]; } }, more: [{ cap: 'Cut along the track: a sleeper down in its seat, the gap either side', clip: () => [4, 0, 0, 1, 0, 0], cam: { dir: '1,-0.12,0.22', r: 46, at: (ps) => { const b = box([ps[0]]); return [4, (b[1] + b[4]) / 2, 2]; } } }] },
  // Underside
  { key: 'bottomStyle', values: ['antistud', 'float'], base: D([st(16)], { ballast: 'ballast' }), cam: under },
  { key: 'undersideGrid', values: ['baseplate', 'track'], base: D([st(12, { heading: 17 })]), cap: 'From below, track turned 17°: the tubes square to the baseplate, or to the track', cam: { dir: '0,-0.12,-1', r: 200, at: (ps) => { const b = box(ps); return [(b[0] + b[3]) / 2, (b[1] + b[4]) / 2, 0]; } }, more: [{ cap: 'Close under a sleeper', cam: { dir: '0,-0.3,-1', r: 95, at: (ps) => { const b = box(ps); return [(b[0] + b[3]) / 2, (b[1] + b[4]) / 2 - 8, 0]; } } }] },
  { key: 'grip', values: ['edges', 'all', 'cells'], base: D([st(6)], { undersideGrid: 'baseplate', sleepers: 'bed' }), cap: 'From below', cam: { dir: '0.2,-0.45,-1', dist: 1.75 } },
  // Switches: points
  { key: 'mechStyle', values: ['plates', 'tines'], base: D(sw), cap: 'From above', cam: toe, more: [{ cap: 'From below', cam: { dir: '0.8,-0.7,-1', r: 250, at: () => [4, 48, 0] } }, { cap: 'The moving parts by themselves', pick: /points|throw|lever/, cam: { dir: '1,-0.8,0.9', r: 190, at: () => [8, 44, 4] } }] },
  { key: 'pointBlades', values: ['2', '1'], base: D(sw), cam: toe, more: [APART] },
  { key: 'bladeStyle', values: ['simple', 'prototype', 'sprung'], base: D(sw), cam: toe, more: [{ cap: 'One blade by itself', pick: /points-a/, cam: { dir: '1,-0.7,0.8', r: 105, at: (ps) => mid(ps) } }, { cap: 'The blade from below', pick: /points-a/, cam: { dir: '0.8,-0.7,-0.9', r: 105, at: (ps) => mid(ps) } }] },
  // (close on the blade's front, where the lip is, and its heel's pin in the distance)
  { key: 'bladeRelief', values: [false, true], base: D(sw, { bladeStyle: 'sprung' }), cap: 'A blade cut across: its plate beside the rail, flat or with the groove', pick: /points-a/, clip: (ps) => { const m = mid(ps); return [0, m[1], 0, 0, -1, 0]; }, cam: { dir: '0.15,-1,0.3', r: 40, at: (ps) => mid(ps) }, more: [{ cap: 'Where along the blade it runs (orange)', pick: /points-a/, mark: 'cut', cam: { dir: '1,-0.6,1.1', r: 100, at: (ps) => mid(ps) } }] },
  { key: 'bladeLip', values: ['pin', 'front'], base: D(sw, { bladeStyle: 'prototype' }), cap: 'Without the blades: the pins, and the track in front of them', pick: /base/, mark: 'added', cam: { dir: '0.7,-1,1', r: 135, at: () => [0, 38, 5] }, more: [{ cap: 'With the blades on', cam: { dir: '1,-1.1,1', r: 95, at: () => [-12, 26, 6] } }] },
  { key: 'pointThrow', values: [3, 6], base: D(sw), cap: 'The open blade\'s tip, from above: how far it stands off its rail', cam: { dir: '0,-0.12,1', r: 62, at: () => [14, 20, 6] }, more: [{ cap: 'The points and their lever', cam: { dir: '0.3,-0.5,1', r: 160, at: () => [8, 36, 6] } }] },
  { key: 'pointClearance', values: [0.3, 0.8], base: D(sw), cap: 'The slider and the lever from above: the gaps round them', cam: { dir: '0,-0.12,1', r: 75, at: () => [27, 28, 6] }, more: [{ cap: 'Cut across the slider: the gap round it', clip: () => [24, 0, 0, 1, 0, 0], cam: { dir: '1,-0.15,0.25', r: 42, at: () => [24, 28, 3] } }] },
  // (a switch long enough past its frog for the branch's own ties: an R40 branch of 56.25 degrees off a 48-stud straight, from above, lying along the picture, filling it)
  { key: 'tiesPastFrog', values: ['long', 'route'], base: D([st(48), { name: 'B', x: 0, y: 0, heading: 0, segs: [{ kind: 'curve', radius: 40, angle: 56.25 }], throwSide: 'left' }]), pick: /base/, cam: { dir: '0.3,0.04,1', r: 455, at: () => [-55, 192, 3] } },
  // (two tracks crossing at 45 degrees on sleepers, from above: the crossing's bed solid, or the long ties on through it)
  { key: 'diamondBed', values: ['solid', 'ties'], base: D([st(32, { y: -16 }), { name: 'B', x: -11.313708, y: -11.313708, heading: -45, segs: [{ kind: 'straight', studs: 32 }] }]), cam: { dir: '0.2,-0.3,1', r: 190, at: () => [0, 0, 3] } },
  { key: 'springPreload', values: [0, 3], base: D(sw, { bladeStyle: 'sprung' }), cap: 'The blades from below: the room the springs bend in, wider for more preload (orange: where it differs)', pick: /points/, mark: true, cam: { dir: '0,-0.12,-1', r: 135, at: () => [0, 44, 4] }, more: [{ cap: 'The points from above', cam: tips(150, 40) }] },
  // Switches: tines mechanism
  { key: 'pointsPieces', values: ['1', '2'], base: D(sw, { mechStyle: 'tines' }), cap: 'The moving parts by themselves', pick: /points|throw|lever/, cam: { dir: '1,-0.8,0.9', r: 190, at: () => [8, 48, 2] }, more: [{ cap: 'In place, from below', cam: { dir: '0.3,-0.5,-1', r: 230, at: () => [6, 48, 0] } }] },
  { key: 'pointsModule', values: ['built-in', 'layers'], base: D(sw, { mechStyle: 'tines', ballast: 'ballast' }), cap: 'Taken apart: the points go in from below, or lie on the bed under a layer of their own', move: (p) => (/-lid/.test(p.name) ? [0, 0, 44] : /-points/.test(p.name) ? [0, 0, 24] : /-throw/.test(p.name) ? [0, 0, 14] : /-lever/.test(p.name) ? [24, 0, 24] : [0, 0, 0]), cam: { dir: '1,-0.8,0.7', r: 380, at: () => [6, 60, 18] }, more: [{ cap: 'From below', cam: { dir: '0.5,-0.6,-1', r: 300, at: () => [4, 60, 0] } }] },
  { key: 'springThickness', values: [0.9, 2], base: D(sw, { mechStyle: 'tines' }), cap: 'The points\' plate by itself, from above: its tines', pick: /points/, cam: { dir: '0,-0.12,1', r: 170, at: (ps) => mid(ps) }, more: [{ cap: 'In place, from below', cam: { dir: '0.1,-0.3,-1', r: 190, at: () => [4, 48, 0] } }] },
  { key: 'springLength', values: [5, 8], base: D(sw, { mechStyle: 'tines' }), cap: 'The points\' plate by itself, from above: its tines', pick: /points/, cam: { dir: '0,-0.12,1', r: 190, at: (ps) => mid(ps) }, more: [{ cap: 'In place, from below', cam: { dir: '0.1,-0.3,-1', r: 210, at: () => [4, 48, 0] } }] },
  { key: 'bladeDiscD', values: [14, 22], base: D(sw, { mechStyle: 'tines' }), cap: 'The points\' plate by itself, from above: the disc it turns on', pick: /points/, cam: { dir: '0,-0.12,1', r: 170, at: (ps) => mid(ps) }, more: [{ cap: 'In place, from below', cam: { dir: '0.1,-0.3,-1', r: 190, at: () => [4, 48, 0] } }] },
  // Switches: throw
  { key: 'throwStyle', values: ['built-in', 'bracket', 'stand', 'nail', 'bricktracks'], base: D(sw), cam: { dir: '1.1,-0.7,1', r: 165, at: () => [18, 30, 6] }, more: [APART] },
  // (the BrickTracks stand's eyes, both sides, from above)
  { key: 'btEyeHole', values: [3.3, 3.8], base: D(sw, { throwStyle: 'bricktracks' }), cap: 'One eye from above', cam: { dir: '0,-0.12,1', r: 48, at: () => [30, 28, 5] }, more: [{ cap: 'Where the eyes are: one each side', cam: { dir: '0.15,-0.5,1', r: 190, at: () => [0, 30, 4] } }] },
  // (the cross-bar: from above the throw, both ends of the bar in view)
  { key: 'leverHousing', values: ['arm', 'crossbar'], base: D(sw), cam: { dir: '0.1,-0.6,1', r: 190, at: () => [0, 26, 6] } },
  // (each lever set by hand how far along it is: its slider not moved along to clear the next set's, so each pair's meet)
  { key: 'threeWayLevers', values: ['1', '2'], base: D(TEMPLATES['Three-way switch (one throw)'].routes), cam: { dir: '0.1,-0.6,1', r: 215, at: () => [0, 42, 6] }, more: [{ ...APART, move: (p) => (/-lever/.test(p.name) ? [0, 0, 40] : parted(p)), cam: { dir: '0.5,-1,0.9', r: 330, at: () => [0, 46, 24] } }] },
  // (three tracks 9 studs apart, a crossover from the middle one to the left one: the middle track's points have a track
  // a stud off on each side, their lever on one or the other whichever side it's on. As a nail switch it goes together
  // (nail-switch.test.ts); with a slider, the lever's in the way of trains, and the build says so)
  { key: 'slipLevers', values: ['corner', 'reference', 'straight'], base: D(TEMPLATES['Double slip R104 left'].routes, { pointBlades: 1 }), cap: 'From above', cam: { dir: '0,-0.1,1', dist: 1.75 } },
  { key: 'boxedThrow', values: ['nail', 'slider'], base: D(BOXED_IN), cam: { dir: '0.2,-0.8,1.1', r: 300, at: () => [0, 120, 6] } },
  // (the snap clamp on the lever's arm, with the default sprung blades; from above the points, the lever beside them)
  { key: 'throwAction', values: ['detent', 'overcentre', 'snap'], base: D(sw), cam: { dir: '0.45,-0.75,1', r: 165, at: () => [12, 32, 6] }, more: [APART] },
  { key: 'throwSide', values: ['auto', 'left', 'right'], base: D(sw), alike: ['auto', 'right'], cap: 'From above, the lever on one side or the other', cam: { dir: '0,-0.2,1', r: 290, at: () => [0, 70, 6] } },
  { key: 'leverOffset', values: [1, 3], base: D(sw), cam: { dir: '0.2,-0.5,1', r: 190, at: () => [18, 34, 6] } },
  { key: 'throwBallast', values: [false, true], base: D(sw, { ballast: 'ballast' }), cam: throwCam },
  // Check rails and flangeways (a crossing's: its check rails, and the flangeways through it)
  { key: 'checkRailLen', values: [3.75, 8], base: D(cross22), cap: 'A crossing from above (orange: where the check rails differ)', mark: true, cam: { dir: '0,-0.35,1', r: 190, at: (ps) => mid(ps) } },
  { key: 'checkRailW', values: [1, 3], base: D(cross22), cap: 'A crossing\'s check rails from above (orange: where they differ)', mark: true, cam: { dir: '0,-0.25,1', r: 100, at: (ps) => mid(ps) } },
  { key: 'checkRailFlare', values: [1.5, 4], base: D(cross22), cap: 'A crossing\'s check rails from above: their bent ends (orange: where they differ)', mark: true, cam: { dir: '0,-0.25,1', r: 100, at: (ps) => mid(ps) } },
  { key: 'flangeway', values: [3, 4], base: D(cross22), cap: 'A crossing from above: the gaps beside the rails (orange: where they differ)', mark: true, cam: { dir: '0,-0.15,1', r: 85, at: (ps) => mid(ps) } },
  { key: 'flangewayDepth', values: [3, 6], base: D(cross22), cap: 'A crossing cut where one rail runs into another: how far down the gap for the flanges goes', clip: () => [0, -101, 0, 0, -1, 0], cam: { dir: '0.12,-1,0.45', r: 52, at: () => [18, -101, 6] }, more: [{ cap: 'From above (orange: where it\'s cut deeper)', mark: 'cut', cam: { dir: '0.15,-0.6,1', r: 95, at: () => [10, -88, 6] } }] },
  // Banked curves (seen from the side: where the outer rail rises)
  { key: 'bankRampAt', values: ['straight', 'curve'], base: D(banked, { bankClimb: 20, bankRampStuds: 24 }), cap: 'From the outside, heights stretched 6 times and coloured: blue is level, red is where the outer rail is highest', tint: () => 'b9c0c8', heat: BANK_HEAT, zscale: 6, cam: { dir: '1,-0.3,0.35', dist: 1.6 } },
  { key: 'bankRampStuds', values: [16, 40], base: D(banked, { bankClimb: 20 }), cap: 'From the outside, heights stretched 6 times and coloured: how long the outer rail takes to rise', tint: () => 'b9c0c8', heat: BANK_HEAT, zscale: 6, cam: { dir: '1,-0.3,0.35', dist: 1.6 } },
  { key: 'bankClimb', values: [40, 150], base: D(bankedLong, { bankRampStuds: 8 }), cap: 'From the outside, heights stretched 6 times and coloured: a gentler climb needs a longer ramp', tint: () => 'b9c0c8', heat: BANK_HEAT, zscale: 6, cam: { dir: '1,-0.3,0.35', dist: 1.6 } },
  // Buffer stops
  { key: 'bufferStyle', values: ['frame', 'blocks'], base: D([st(16, { endEnd: 'buffer' })], { ballast: 'ballast' }), cam: { dir: '0.9,-1,0.7', r: 150, at: () => [0, 116, 12] } },
  { key: 'bufferPostPlates', values: [8, 14], base: D([st(16, { endEnd: 'buffer' })], { ballast: 'ballast', bufferStyle: 'blocks' }), cam: { dir: '0.9,-1,0.5', r: 150, at: () => [0, 116, 14] } },
  { key: 'bufferBeamBottom', values: [2, 8], base: D([st(16, { endEnd: 'buffer' })], { ballast: 'ballast' }), cap: 'Seen along the track (orange: where the beam differs)', mark: 'added', cam: { dir: '0.5,-1,0.3', r: 130, at: () => [0, 116, 14] } },
  { key: 'bufferBeamTop', values: [12, 18], base: D([st(16, { endEnd: 'buffer' })], { ballast: 'ballast' }), cap: 'Seen along the track (orange: where the beam differs)', mark: 'added', cam: { dir: '0.5,-1,0.3', r: 130, at: () => [0, 116, 14] } },
  { key: 'bufferPinHoles', values: [true, false], base: D([st(16, { endEnd: 'buffer' })], { ballast: 'ballast', bufferStyle: 'blocks' }), cap: 'The posts\' faces', cam: { dir: '0.35,-1,0.3', r: 120, at: () => [0, 116, 14] } },
  // Print bed and cutting into parts (each part its own colour)
  { key: 'printBedX', values: [256, 160], base: D(bend, { splitTrack: 'bed', printBedY: 160 }), cap: 'Its biggest part on the print bed, X left to right', bed: true, cam: { dir: '0,-0.25,1', dist: 1.7 }, more: [{ cap: 'The parts the track is cut into', apart: 0.12, cam: { dir: '0.1,-0.25,1', dist: 1.8 } }] },
  { key: 'printBedY', values: [256, 160], base: D(bend, { splitTrack: 'bed', printBedX: 160 }), cap: 'Its biggest part on the print bed, Y front to back', bed: true, cam: { dir: '0,-0.25,1', dist: 1.7 }, more: [{ cap: 'The parts the track is cut into', apart: 0.12, cam: { dir: '0.1,-0.25,1', dist: 1.8 } }] },
  { key: 'cutParts', values: ['yes', 'no'], base: D(bend, { printBedX: 200, printBedY: 200, legoTrack: 'print' }), cap: 'Each part its own colour, pulled apart', apart: 0.12, cam: { dir: '0.15,-0.3,1', dist: 1.8 } },
  { key: 'splitTrack', values: ['bed', 'lengths'], base: D(bend, { printBedX: 200, printBedY: 200 }), cap: 'Each part its own colour, pulled apart', apart: 0.12, cam: { dir: '0.15,-0.3,1', dist: 1.8 } },
  { key: 'pieceLengthStuds', values: [16, 8], base: D([st(48)], { legoTrack: 'print' }), explode: 12, cam: { dir: '1,-0.5,1', dist: 1.6 } },
  { key: 'baseplate', values: ['0', '16', '32', '48', '64', '96'], base: D(bend, { splitTrack: 'bed', baseplateX: 20, baseplateY: 20, printBedX: 1000, printBedY: 1000 }), cap: 'The track (each part its own colour) over its baseplates (green): cut at their edges', plates: true, cam: { dir: '0,-0.12,1', r: 1120, at: () => [-240, 266, 0] } },
  { key: 'baseplateX', values: [0, 8], base: D(bend, { splitTrack: 'bed', baseplate: 32 }), cap: 'The baseplates (green) moved left or right under the track, and its cuts with them', plates: true, cam: { dir: '0,-0.12,1', r: 1120, at: () => [-240, 266, 0] } },
  { key: 'baseplateY', values: [0, 8], base: D(bend, { splitTrack: 'bed', baseplate: 32 }), cap: 'The baseplates (green) moved up or down under the track, and its cuts with them', plates: true, cam: { dir: '0,-0.12,1', r: 1120, at: () => [-240, 266, 0] } },
  { key: 'studsAtCuts', values: ['off', 'whole', 'split'], base: D(curve, { splitTrack: 'bed', baseplate: 16, sleepers: 'bed', curveStuds: 'follow' }), cap: 'Along a cut, from above, the two parts pulled apart', explode: -10, cam: { dir: '0,-0.3,1', r: 135, at: (ps) => { const b = box([ps[0]]); return [(b[0] + b[3]) / 2, b[1] - 5, 4]; } } },
  // (the R104 switch cut as its kit: the base's cut across the branch along the grid, or square to the branch)
  { key: 'slipCuts', values: ['none', 'reference'], base: D(TEMPLATES['Double slip R104 left'].routes, { pointBlades: 1, printBedX: 256, printBedY: 256 }), cap: 'Each part its own colour', cam: { dir: '0,-0.1,1', dist: 1.75 } },
  { key: 'pathSquare', values: [false, true], base: { ...TEMPLATES['Switch R104 left, base and detachable modules'], options: { ...TEMPLATES['Switch R104 left, base and detachable modules'].options, pathSquare: false } }, cap: 'Where the cut crosses the branch, its parts pulled apart', apart: 0.12, cam: { dir: '0,-0.15,1', r: 210, at: () => [-24, 232, 6] }, more: [{ cap: 'The whole switch', apart: 0.12, cam: { dir: '0,-0.2,1', dist: 1.6 } }] },
  // (the star crossing set: one part of its five crossings, too big for the bed, or cut where its pieces join)
  { key: 'jointCuts', values: [false, true], base: { ...TEMPLATES['Narrow-gauge star crossing 45° over two standard tracks'], options: { ...TEMPLATES['Narrow-gauge star crossing 45° over two standard tracks'].options, jointCuts: false } }, explode: 10, cam: above },
  // Bought track (printed blue, LEGO's green, BrickTracks' purple, as the 3D view)
  { key: 'legoTrack', values: ['lego', 'lego-only', 'print'], base: D([{ name: 'A', x: 0, y: 0, heading: 0, segs: [{ kind: 'straight', studs: 16 }, { kind: 'curve', radius: 40, angle: 22.5 }, { kind: 'curve', radius: 104, angle: 11.25 }] },
    { name: 'S', x: 24, y: 0, heading: 0, segs: [{ kind: 'straight', studs: 32 }] }, { name: 'SB', x: 24, y: 0, heading: 0, segs: [{ kind: 'curve', radius: 40, angle: -36.8699 }, { kind: 'curve', radius: 40, angle: 14.3699 }] },
    { name: 'R', x: 64, y: 0, heading: 0, segs: [{ kind: 'straight', studs: 40 }] }, { name: 'RB', x: 64, y: 0, heading: 0, segs: [{ kind: 'curve', radius: 104, angle: -22.5 }] }]),
  tint: bought, cam: { dir: '0.15,-0.35,1', dist: 2.2 } },
  { key: 'boughtBallast', values: ['each', 'together'], base: D(sw, { ballast: 'ballast', legoTrack: 'lego', printBedX: 180, printBedY: 180 }), cap: 'The ballast\'s parts pulled apart, LEGO\'s switch (green) lifted off', move: (p, k, ps) => { if (p.lego) return [0, 0, 60]; const b = box([p]), m = mid(ps.filter((q) => !q.lego)); return [0.12 * ((b[0] + b[3]) / 2 - m[0]), 0.12 * ((b[1] + b[4]) / 2 - m[1]), 0]; }, cam: { dir: '0.5,-0.8,0.9', dist: 1.7 }, more: [{ cap: 'The ballast alone, from above', pick: /ballast/, apart: 0.1, cam: { dir: '0,-0.15,1', dist: 1.7 } }] },
  // Joints (two parts pulled apart at the cut)
  { key: 'joint', values: ['lego', 'dovetail', 'butt', 'flataxle', 'axle'], base: D([st(32), st(32, { name: 'B', x: 16 })], { ballast: 'buddy', printBedX: 160, printBedY: 160, splitTrack: 'bed', legoTrack: 'print' }), pick: /^track[12]$/, explode: -24, cap: 'The two parts pulled apart at the cut', cam: { dir: '0.8,-0.6,1', r: 190, at: cutGap }, more: [{ cap: 'One part\'s cut end, straight on (its axle holes, if it has any)', pick: /^track1$/, cam: { dir: '0.15,-1,0.35', r: 130, at: (ps) => { const b = box(ps); return [(b[0] + b[3]) / 2, b[1], 3]; } } }, { cap: 'From below', pick: /^track[12]$/, explode: -24, cam: { dir: '0.6,-0.6,-1', r: 190, at: cutGap } }] },
  { key: 'axleStuds', values: [2, 4], base: D([st(32), st(32, { name: 'B', x: 16 })], { ballast: 'buddy', printBedX: 160, printBedY: 160, splitTrack: 'bed', legoTrack: 'print', joint: 'flataxle' }), pick: /^track[12]$/, explode: -24, cap: 'Cut level with the axle holes, from above: how far each goes in (orange: further than with the other)', mark: 'cut', clip: () => [0, 0, AXLE_Z, 0, 0, 1], cam: { dir: '0,-0.2,1', r: 175, at: cutGap } },
  { key: 'tongueRails', values: ['all', 'square'], base: D(cross22, { printBedX: 150, printBedY: 150 }), pick: /^track[12]$/, explode: -22, cap: 'A crossing pulled apart at its cut', cam: { dir: '0.5,-0.7,1', r: 210, at: cutGap }, more: [{ cap: 'One part\'s cut end', pick: /^track2$/, cam: { dir: '0.35,-1,0.6', r: 150, at: faceOf } }] },
  { key: 'endSupports', values: [true, false], base: D([st(16)], { legoTrack: 'print' }), supports: true, cap: 'A track\'s end as it prints, the supports to break off orange', cam: { dir: '0.7,-1,0.45', r: 125, at: (ps) => { const b = box(ps); return [0, b[1] + 4, 4]; } }, more: [{ cap: 'Close on one rail\'s end, from low down', supports: true, cam: { dir: '0.9,-1,0.12', r: 60, at: (ps) => { const b = box(ps); return [20, b[1] + 3, 4]; } } }] },
  { key: 'pegOnBallast', values: [false, true], base: D([st(16)], { ballast: 'ballast', legoTrack: 'print' }), cap: 'A track\'s end (the peg and clip orange)', mark: 'added', cam: { dir: '0.5,-1,0.7', r: 150, at: (ps) => { const b = box(ps); return [0, b[1] + 4, 3]; } } },
  { key: 'axleHoles', values: [false, true], base: D([st(16)], { ballast: 'buddy', legoTrack: 'print' }), cap: 'A track\'s end, straight on: the holes for LEGO axles in its bed', cam: { dir: '0.12,-1,0.3', r: 125, at: (ps) => { const b = box(ps); return [0, b[1], 2]; } }, more: [{ cap: 'Cut level with the holes, from above', clip: () => [0, 0, AXLE_Z, 0, 0, 1], mark: 'cut', cam: { dir: '0,-0.2,1', r: 170, at: (ps) => { const b = box(ps); return [0, b[1] + 26, 0]; } } }] },
  // Labels (the flat underside, from below)
  { key: 'labelText', values: ['', 'YARD'], base: D([st(16)], { ...label, legoTrack: 'print' }), cap: 'Underneath (the engraving coloured orange)', engraved: true, cam: underClose },
  { key: 'labelSize', values: [true, false], base: D([st(16)], { ...label, legoTrack: 'print', labelText: 'YARD' }), cap: 'Underneath (the engraving coloured orange)', engraved: true, cam: underClose },
  { key: 'labelGauge', values: [false, true], base: D([st(16)], { ...label, legoTrack: 'print', labelText: 'YARD' }), cap: 'Underneath (the engraving coloured orange)', engraved: true, cam: underClose },
  { key: 'labelParts', values: [true, false], base: D([st(32)], { ...label, splitTrack: 'bed', printBedX: 160, printBedY: 160, labelText: 'YARD' }), pick: /^track1$/, cap: 'Underneath (the engraving coloured orange)', engraved: true, cam: underClose },
  // LEGO fit (close on a stud and the tubes underneath)
  { key: 'studFit', values: [0.18, 0.5], base: D([st(4)], { ballast: 'ballast', legoTrack: 'print', sleepers: 'bed' }), cap: 'Two studs from above (orange: the ring between a tight stud and a loose one)', mark: true, cam: { dir: '0,-0.05,1', r: 34, at: (ps) => { const b = box(ps); return [b[3] - 4, b[1] + 12, b[5] - 1]; } }, more: [{ cap: 'The studs from the side', cam: { dir: '0.3,-1,0.6', r: 60, at: (ps) => { const b = box(ps); return [b[3] - 10, b[1] + 8, b[5] - 3]; } } }] },
  { key: 'antistudFit', values: [-0.09, 0.4], base: D([st(4)], { ballast: 'ballast', legoTrack: 'print' }), cap: 'The tubes from below (orange: where a tight fit and a loose one differ)', mark: true, cam: { dir: '0,-0.05,-1', r: 60, at: (ps) => { const c = mid(ps); return [c[0], c[1], 0]; } } },
  { key: 'axleFit', values: [0.1, 0.3], base: D([mono(8)]), cap: 'An axle hole, straight on (orange: where a tight one and a loose one differ)', mark: true, cam: { dir: '0,-1,0.03', r: 32, at: () => [8, 0, 7] }, more: [{ cap: 'Where it is: a monorail track\'s end', cam: { dir: '0.4,-1,0.4', r: 90, at: () => [0, 0, 7] } }] },
  // Fit coupons (Test print 11: the row from above; underneath for the anti-stud fit)
  { key: 'couponStudFit', values: [0.18, 0.3], base: TEMPLATES['Test print 11: fit coupons'], cap: 'The middle coupon: its fit is engraved on it, its studs that size', pick: /^fit4/, cam: { dir: '0,-0.3,1', dist: 1.9 }, more: [{ cap: 'The whole row', cam: { dir: '0,-0.3,1', dist: 1.75 } }] },
  { key: 'couponAntistudFit', values: [-0.09, 0.1], base: TEMPLATES['Test print 11: fit coupons'], cap: 'The middle coupon: its fit is engraved on it', pick: /^fit4/, cam: { dir: '0,-0.3,1', dist: 1.9 }, more: [{ cap: 'The same from below: its tubes', pick: /^fit4/, mark: true, cam: { dir: '0,-0.3,-1', dist: 1.9 } }] },
  { key: 'couponStep', values: [0.05, 0.1], base: TEMPLATES['Test print 11: fit coupons'], cap: 'Three coupons in a row: the fits engraved on them further apart', pick: /^fit[345]/, cam: { dir: '0,-0.3,1', dist: 1.8 } },
  { key: 'couponCount', values: [7, 5, 9], base: TEMPLATES['Test print 11: fit coupons'], cam: above },
  // Monorail
  { key: 'monoEndStuds', values: ['side', 'top', 'none'], base: D([mono(8)]), cam: { dir: '1,-1,0.8', r: 100, at: () => [0, 4, 7] } },
  { key: 'monoAxleHoles', values: [true, false], base: D([mono(8)]), cam: { dir: '0.6,-1,0.4', r: 90, at: () => [0, 0, 7] } },
  { key: 'monoAxleLengthStuds', values: [2, 6], base: D([mono(8)]), cap: 'Cut level with the axle holes, from above: how far they go in', clip: () => [0, 0, MONO_AXLE_Z, 0, 0, 1], mark: 'cut', cam: { dir: '0,-0.15,1', r: 130, at: () => [0, 24, 7] } },
  { key: 'monoAntistudFit', values: [0.1, 0.5], base: D([mono(8)]), cap: 'An end from below: where LEGO\'s studs go in (orange: where a tight fit and a loose one differ)', mark: true, cam: { dir: '0,-0.05,-1', r: 55, at: () => [0, 6, 0] } },
  { key: 'monoLegoAntistud', values: ['short', 'lego'], base: D([mono(8)]), cap: 'Cut along an end: how deep the hollow for LEGO\'s studs is', clip: () => [4, 0, 0, 1, 0, 0], cam: { dir: '1,-0.25,-0.25', r: 62, at: () => [4, 10, 5] }, more: [{ cap: 'From below', cam: { dir: '0.4,-0.6,-1', r: 95, at: () => [0, 10, 0] } }] },
  { key: 'monoLabels', values: ['name', 'part', 'none'], base: D([mono(16)], { labelText: 'LOOP' }), cap: 'Underneath (the engraving coloured orange)', engraved: true, cam: { dir: '0.05,-0.1,-1', r: 95, at: (ps) => { const c = mid(ps); return [c[0], c[1], 0]; } } },
  { key: 'monoSwitchFit', values: [0.3, 0.6], base: D(TEMPLATES['Monorail points right (as LEGO\'s)'].routes), cap: 'The points from above (orange: where the gaps round the moving parts differ)', mark: true, cam: { dir: '0,-0.15,1', r: 230, at: (ps) => { const b = box(ps); return [(b[0] + b[3]) / 2, b[1] + 100, 10]; } }, more: [{ cap: 'Its parts, taken apart', move: (p) => (/deck/.test(p.name) ? [0, 0, 70] : /base/.test(p.name) ? [0, 0, 0] : [0, 0, 35]), cam: { dir: '0.8,-0.9,0.7', dist: 1.5 } }] },
  { key: 'monoBank', values: [0, 10], base: D(MONO_BEND), cap: 'Cut across the middle of the curve: its top level, or leaning in', clip: () => { const a = Math.PI / 4, c = 28 * 8; return [-c + c * Math.cos(a), 64 + c * Math.sin(a), 0, Math.sin(a), -Math.cos(a), 0]; }, cam: { dir: '0.85,-1,0.35', r: 95, at: () => { const a = Math.PI / 4, c = 28 * 8; return [-c + c * Math.cos(a), 64 + c * Math.sin(a), 8]; } }, more: [{ cap: 'The whole curve', cam: { dir: '1,-0.35,0.4', dist: 1.5 } }] },
  { key: 'monoBankRampStuds', values: [10, 20], base: D(MONO_BEND, { monoBank: 10 }), cap: 'Coloured by height, from above: how soon the outer side is up', tint: () => 'b9c0c8', heat: [13, 19], cam: { dir: '0.1,-0.2,1', dist: 1.7 }, more: [{ cap: 'From the side, heights stretched 3 times', tint: () => 'b9c0c8', heat: [13, 19], zscale: 3, cam: { dir: '1,-0.25,0.35', dist: 1.6 } }] },
  { key: 'monoSupportStuds', values: [0, 16], base: D([mono(32)]), cam: { dir: '1,-0.9,0.5', dist: 1.9 } },
  { key: 'monoSupportBricks', values: [5, 10], base: D([mono(16)], { monoSupportStuds: 16 }), cam: { dir: '1,-0.9,0.4', dist: 1.9 } },
  { key: 'monoSupportPlates', values: [0, 2], base: D([mono(16)], { monoSupportStuds: 16 }), cap: 'From the side: the track two plates (6.4 mm) higher', cam: { dir: '1,-0.12,0.08', dist: 1.6 } },
  { key: 'monoSupportBaseXStuds', values: [4, 8], base: D([mono(16)], { monoSupportStuds: 16 }), cap: 'A support\'s base wider across the track', cam: { dir: '0.7,-1,0.6', dist: 1.7 } },
  { key: 'monoSupportBaseYStuds', values: [4, 8], base: D([mono(16)], { monoSupportStuds: 16 }), cap: 'A support\'s base longer along the track', cam: { dir: '1,-0.7,0.6', dist: 1.7 } },
  { key: 'monoSupportAntistud', values: [true, false], base: D([mono(16)], { monoSupportStuds: 16 }), pick: /support1/, cap: 'One support from below', cam: { dir: '0.5,-0.7,-0.9', dist: 1.8 } },
  { key: 'monoSupportBaseStuds', values: [true, false], base: D([mono(16)], { monoSupportStuds: 16 }), pick: /support1/, cap: 'One support by itself', cam: { dir: '0.7,-1,0.8', dist: 1.8 } },
  { key: 'monoSupportSolid', values: [false, true], base: D([mono(16)], { monoSupportStuds: 16 }), pick: /support1/, cap: 'One support by itself', cam: { dir: '0.6,-1,0.35', dist: 1.8 } },
  { key: 'monoRampJoint', values: ['axles', 'noaxles', 'apart'], base: D(TEMPLATES['Monorail ramp (as LEGO\'s)'].routes, { monoSupportStuds: 32, printBedX: 256, printBedY: 256 }), cap: 'The support in the middle, from the side: where the ramp is cut, and how high the support reaches', cam: { dir: '1,-0.12,0.05', r: 170, at: () => [0, 256, 28] }, more: [{ cap: 'Pulled apart there, from low down', move: (p) => (/support/.test(p.name) ? [0, 0, -24] : /-1$/.test(p.name) ? [0, -14, 0] : /-3$/.test(p.name) ? [0, 14, 0] : [0, 0, 0]), cam: { dir: '1,-0.5,-0.25', r: 190, at: () => [0, 256, 14] } }] },
];
