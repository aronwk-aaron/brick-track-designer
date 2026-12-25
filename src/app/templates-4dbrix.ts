// The second maker's range (4DBrix): its modular R40 switches as they go together, and its plain track. A switch there
// is two 16-stud sections, the points and the diverging part (its files' sections are 137.2 mm long: 16 studs and the
// same 9.2 mm of end joint on each); here each is the whole switch, one design. Geometry from the parts library's
// ends (studs, degrees): every branch an R40 curve of 36.87 degrees, 24 studs on and 8 over. All printed.
// Parts that are the same track as one in the other maker's group have no second template: the R88 curve of 11.25
// degrees, the 16-stud straight, the narrow-gauge straights of 16, 8 and 4 studs and the narrow-gauge R24 curve.
// Not yet templates: the double crossover with one lever inside and one outside, the two yards, the monorail parts
// (cross switch, diagonal straights, ramp extensions).
import type { Design } from './design';

export const RANGE2: Record<string, Design> = {
  // (two 16-stud sections, the points and the diverging part: a 32-stud straight, the branch an R40 curve of 36.87 degrees, ending 24 on and 8 over; the lever on the straight side)
  'Modular switch R40 left, lever outside': { version: 1, gaugeStuds: 4, options: { legoTrack: 'print' }, routes: [{ name: 'Straight', x: 0, y: 0, heading: 0, segs: [{ kind: 'straight', studs: 32 }] }, { name: 'Branch', x: 0, y: 0, heading: 0, segs: [{ kind: 'curve', radius: 40, angle: 36.869898 }], throwSide: 'right' }] },
  // (as the modular switch, its lever on the branch side)
  'Modular switch R40 left, lever inside': { version: 1, gaugeStuds: 4, options: { legoTrack: 'print' }, routes: [{ name: 'Straight', x: 0, y: 0, heading: 0, segs: [{ kind: 'straight', studs: 32 }] }, { name: 'Branch', x: 0, y: 0, heading: 0, segs: [{ kind: 'curve', radius: 40, angle: 36.869898 }], throwSide: 'left' }] },
  // (the yard's diverging part: the straight 29.375 studs, the branch the R40 curve of 36.87 degrees and 3.39 studs straight on)
  'Modular yard switch R40 left': { version: 1, gaugeStuds: 4, options: { legoTrack: 'print' }, routes: [{ name: 'Straight', x: 0, y: 0, heading: 0, segs: [{ kind: 'straight', studs: 29.375 }] }, { name: 'Branch', x: 0, y: 0, heading: 0, segs: [{ kind: 'curve', radius: 40, angle: 36.869898 }, { kind: 'straight', studs: 3.385417 }], throwSide: 'right' }] },
  // (two switches branch to branch: two tracks 16 studs apart, each straight 32 studs, the second 16 on; the crossover two R40 curves of 36.87 degrees, 48 studs along; the levers between the tracks)
  'Modular crossover R40 left': { version: 1, gaugeStuds: 4, options: { legoTrack: 'print' }, routes: [{ name: 'A', x: 0, y: 0, heading: 0, segs: [{ kind: 'straight', studs: 32 }] }, { name: 'B', x: -16, y: 16, heading: 0, segs: [{ kind: 'straight', studs: 32 }] }, { name: 'Over', x: 0, y: 0, heading: 0, segs: [{ kind: 'curve', radius: 40, angle: 36.869898 }, { kind: 'curve', radius: 40, angle: -36.869898 }], throwSide: 'left' }] },
  // (two sections, 24 studs along: an R40 curve of 36.87 degrees each way, ending 8 studs over each side)
  'Modular wye R40, lever on the left': { version: 1, gaugeStuds: 4, options: { legoTrack: 'print' }, routes: [{ name: 'Left', x: 0, y: 0, heading: 0, segs: [{ kind: 'curve', radius: 40, angle: 36.869898 }], throwSide: 'left' }, { name: 'Right', x: 0, y: 0, heading: 0, segs: [{ kind: 'curve', radius: 40, angle: -36.869898 }], throwSide: 'left' }] },
  // (its mirror image)
  'Modular switch R40 right, lever outside': { version: 1, gaugeStuds: 4, options: { legoTrack: 'print' }, routes: [{ name: 'Straight', x: 0, y: 0, heading: 0, segs: [{ kind: 'straight', studs: 32 }] }, { name: 'Branch', x: 0, y: 0, heading: 0, segs: [{ kind: 'curve', radius: 40, angle: -36.869898 }], throwSide: 'left' }] },
  // (as the modular switch, its lever on the branch side)
  'Modular switch R40 right, lever inside': { version: 1, gaugeStuds: 4, options: { legoTrack: 'print' }, routes: [{ name: 'Straight', x: 0, y: 0, heading: 0, segs: [{ kind: 'straight', studs: 32 }] }, { name: 'Branch', x: 0, y: 0, heading: 0, segs: [{ kind: 'curve', radius: 40, angle: -36.869898 }], throwSide: 'right' }] },
  // (the yard's diverging part: the straight 29.375 studs, the branch the R40 curve of 36.87 degrees and 3.39 studs straight on)
  'Modular yard switch R40 right': { version: 1, gaugeStuds: 4, options: { legoTrack: 'print' }, routes: [{ name: 'Straight', x: 0, y: 0, heading: 0, segs: [{ kind: 'straight', studs: 29.375 }] }, { name: 'Branch', x: 0, y: 0, heading: 0, segs: [{ kind: 'curve', radius: 40, angle: -36.869898 }, { kind: 'straight', studs: 3.385417 }], throwSide: 'left' }] },
  // (two switches branch to branch: two tracks 16 studs apart, each straight 32 studs, the second 16 on; the crossover two R40 curves of 36.87 degrees, 48 studs along; the levers between the tracks)
  'Modular crossover R40 right': { version: 1, gaugeStuds: 4, options: { legoTrack: 'print' }, routes: [{ name: 'A', x: 0, y: 0, heading: 0, segs: [{ kind: 'straight', studs: 32 }] }, { name: 'B', x: 16, y: 16, heading: 0, segs: [{ kind: 'straight', studs: 32 }] }, { name: 'Over', x: 0, y: 0, heading: 0, segs: [{ kind: 'curve', radius: 40, angle: -36.869898 }, { kind: 'curve', radius: 40, angle: 36.869898 }], throwSide: 'right' }] },
  // (two sections, 24 studs along: an R40 curve of 36.87 degrees each way, ending 8 studs over each side)
  'Modular wye R40, lever on the right': { version: 1, gaugeStuds: 4, options: { legoTrack: 'print' }, routes: [{ name: 'Left', x: 0, y: 0, heading: 0, segs: [{ kind: 'curve', radius: 40, angle: 36.869898 }], throwSide: 'right' }, { name: 'Right', x: 0, y: 0, heading: 0, segs: [{ kind: 'curve', radius: 40, angle: -36.869898 }], throwSide: 'right' }] },
  // (two sections: a 32-stud straight and an R40 curve of 36.87 degrees each way)
  'Modular three-way R40': { version: 1, gaugeStuds: 4, options: { legoTrack: 'print' }, routes: [{ name: 'Straight', x: 0, y: 0, heading: 0, segs: [{ kind: 'straight', studs: 32 }] }, { name: 'Left', x: 0, y: 0, heading: 0, segs: [{ kind: 'curve', radius: 40, angle: 36.869898 }] }, { name: 'Right', x: 0, y: 0, heading: 0, segs: [{ kind: 'curve', radius: 40, angle: -36.869898 }] }] },
  // (four switch sections and two crossing parts: two tracks 16 studs apart, 48 long, a crossover each way (two R40 curves of 36.87 degrees) crossing in the middle; the levers inside)
  'Modular double crossover R40, levers inside': { version: 1, gaugeStuds: 4, options: { legoTrack: 'print' }, routes: [{ name: 'A', x: 8, y: -24, heading: 0, segs: [{ kind: 'straight', studs: 48 }] }, { name: 'B', x: -8, y: -24, heading: 0, segs: [{ kind: 'straight', studs: 48 }] }, { name: 'A to B', x: 8, y: -24, heading: 0, segs: [{ kind: 'curve', radius: 40, angle: 36.869898 }, { kind: 'curve', radius: 40, angle: -36.869898 }], throwSide: 'left' }, { name: 'B to A', x: -8, y: -24, heading: 0, segs: [{ kind: 'curve', radius: 40, angle: -36.869898 }, { kind: 'curve', radius: 40, angle: 36.869898 }], throwSide: 'right' }] },
  // (four switch sections and two crossing parts: two tracks 16 studs apart, 48 long, a crossover each way (two R40 curves of 36.87 degrees) crossing in the middle; the levers outside)
  'Modular double crossover R40, levers outside': { version: 1, gaugeStuds: 4, options: { legoTrack: 'print' }, routes: [{ name: 'A', x: 8, y: -24, heading: 0, segs: [{ kind: 'straight', studs: 48 }] }, { name: 'B', x: -8, y: -24, heading: 0, segs: [{ kind: 'straight', studs: 48 }] }, { name: 'A to B', x: 8, y: -24, heading: 0, segs: [{ kind: 'curve', radius: 40, angle: 36.869898 }, { kind: 'curve', radius: 40, angle: -36.869898 }], throwSide: 'right' }, { name: 'B to A', x: -8, y: -24, heading: 0, segs: [{ kind: 'curve', radius: 40, angle: -36.869898 }, { kind: 'curve', radius: 40, angle: 36.869898 }], throwSide: 'left' }] },
  // (three tracks 16 studs apart, 48 long: a crossover each way between the middle track and each outer one, three-ways on the middle track)
  'Modular triple crossover R40': { version: 1, gaugeStuds: 4, options: { legoTrack: 'print', splitTrack: 'lengths' }, routes: [{ name: 'Left', x: -16, y: 0, heading: 0, segs: [{ kind: 'straight', studs: 48 }] }, { name: 'Middle', x: 0, y: 0, heading: 0, segs: [{ kind: 'straight', studs: 48 }] }, { name: 'Right', x: 16, y: 0, heading: 0, segs: [{ kind: 'straight', studs: 48 }] }, { name: 'Left to middle', x: -16, y: 0, heading: 0, segs: [{ kind: 'curve', radius: 40, angle: -36.869898 }, { kind: 'curve', radius: 40, angle: 36.869898 }] }, { name: 'Middle to left', x: 0, y: 0, heading: 0, segs: [{ kind: 'curve', radius: 40, angle: 36.869898 }, { kind: 'curve', radius: 40, angle: -36.869898 }] }, { name: 'Middle to right', x: 0, y: 0, heading: 0, segs: [{ kind: 'curve', radius: 40, angle: -36.869898 }, { kind: 'curve', radius: 40, angle: 36.869898 }] }, { name: 'Right to middle', x: 16, y: 0, heading: 0, segs: [{ kind: 'curve', radius: 40, angle: 36.869898 }, { kind: 'curve', radius: 40, angle: -36.869898 }] }],
    // (cut by hand to fit the bed (expert, cut paths): across at 17 and 31 studs, clear of the frogs and of every stud; the
    // middle between them along the three tracks' centre lines, which no rail crosses there. The app cuts the ends itself)
    expert: { cutPaths: [{ id: 'c1', pts: [[-24, 17], [24, 17]] }, { id: 'c2', pts: [[-24, 31], [24, 31]] },
      { id: 'c3', pts: [[-16, 17], [-16, 31]] }, { id: 'c4', pts: [[0, 17], [0, 31]] }, { id: 'c5', pts: [[16, 17], [16, 31]] }] } },
  // (the three-way with an adapter on each branch: an R40 curve of 14.37 degrees back, leaving it at 22.5 degrees as LEGO's switch does)
  'Modular three-way R40 with parallel-track adapters': { version: 1, gaugeStuds: 4, options: { legoTrack: 'print' }, routes: [{ name: 'Straight', x: 0, y: 0, heading: 0, segs: [{ kind: 'straight', studs: 32 }] }, { name: 'Left', x: 0, y: 0, heading: 0, segs: [{ kind: 'curve', radius: 40, angle: 36.869898 }, { kind: 'curve', radius: 40, angle: -14.369898 }] }, { name: 'Right', x: 0, y: 0, heading: 0, segs: [{ kind: 'curve', radius: 40, angle: -36.869898 }, { kind: 'curve', radius: 40, angle: 14.369898 }] }] },
  // (the three-way with an adapter on each branch: an R40 curve of 8.13 degrees on, to 45 degrees)
  'Modular three-way R40 with continuous-curve adapters': { version: 1, gaugeStuds: 4, options: { legoTrack: 'print' }, routes: [{ name: 'Straight', x: 0, y: 0, heading: 0, segs: [{ kind: 'straight', studs: 32 }] }, { name: 'Left', x: 0, y: 0, heading: 0, segs: [{ kind: 'curve', radius: 40, angle: 36.869898 }, { kind: 'curve', radius: 40, angle: 8.130102 }] }, { name: 'Right', x: 0, y: 0, heading: 0, segs: [{ kind: 'curve', radius: 40, angle: -36.869898 }, { kind: 'curve', radius: 40, angle: -8.130102 }] }] },
  // (the wye with the 14.37-degree adapters, each branch leaving at 22.5 degrees)
  'Modular wye R40 with parallel-track adapters': { version: 1, gaugeStuds: 4, options: { legoTrack: 'print' }, routes: [{ name: 'Left', x: 0, y: 0, heading: 0, segs: [{ kind: 'curve', radius: 40, angle: 36.869898 }, { kind: 'curve', radius: 40, angle: -14.369898 }] }, { name: 'Right', x: 0, y: 0, heading: 0, segs: [{ kind: 'curve', radius: 40, angle: -36.869898 }, { kind: 'curve', radius: 40, angle: 14.369898 }] }] },
  // (the wye with the 8.13-degree adapters, each branch to 45 degrees)
  'Modular wye R40 with continuous-curve adapters': { version: 1, gaugeStuds: 4, options: { legoTrack: 'print' }, routes: [{ name: 'Left', x: 0, y: 0, heading: 0, segs: [{ kind: 'curve', radius: 40, angle: 36.869898 }, { kind: 'curve', radius: 40, angle: 8.130102 }] }, { name: 'Right', x: 0, y: 0, heading: 0, segs: [{ kind: 'curve', radius: 40, angle: -36.869898 }, { kind: 'curve', radius: 40, angle: -8.130102 }] }] },
  // (20 to the circle)
  'Curve R56, 18°': { version: 1, gaugeStuds: 4, options: { legoTrack: 'print', splitTrack: 'bed' }, routes: [{ name: 'Track', x: 0, y: 0, heading: 0, segs: [{ kind: 'curve', radius: 56, angle: 18 }] }] },
  // (24 to the circle)
  'Curve R72, 15°': { version: 1, gaugeStuds: 4, options: { legoTrack: 'print', splitTrack: 'bed' }, routes: [{ name: 'Track', x: 0, y: 0, heading: 0, segs: [{ kind: 'curve', radius: 72, angle: 15 }] }] },
  // (the R56 continuous-curve adapter)
  'Curve R56, 5°': { version: 1, gaugeStuds: 4, options: { legoTrack: 'print', splitTrack: 'bed' }, routes: [{ name: 'Track', x: 0, y: 0, heading: 0, segs: [{ kind: 'curve', radius: 56, angle: 5 }] }] },
  // (the continuous-curve adapter: a switch's 36.87 degrees on to 45)
  'Curve R40, 8.13°': { version: 1, gaugeStuds: 4, options: { legoTrack: 'print', splitTrack: 'bed' }, routes: [{ name: 'Track', x: 0, y: 0, heading: 0, segs: [{ kind: 'curve', radius: 40, angle: 8.130102 }] }] },
  // (the parallel-track adapter: a switch's 36.87 degrees back to 22.5)
  'Curve R40, 14.37°': { version: 1, gaugeStuds: 4, options: { legoTrack: 'print', splitTrack: 'bed' }, routes: [{ name: 'Track', x: 0, y: 0, heading: 0, segs: [{ kind: 'curve', radius: 40, angle: 14.369898 }] }] },
  // (the yard adapter)
  'Straight, 10.67 studs': { version: 1, gaugeStuds: 4, options: { legoTrack: 'print', splitTrack: 'bed' }, routes: [{ name: 'Track', x: 0, y: 0, heading: 0, segs: [{ kind: 'straight', studs: 10.666667 }] }] },
  // (from the maker's own files: 201.2 mm with its end joints)
  'Straight, 24 studs': { version: 1, gaugeStuds: 4, options: { legoTrack: 'print', splitTrack: 'bed' }, routes: [{ name: 'Track', x: 0, y: 0, heading: 0, segs: [{ kind: 'straight', studs: 24 }] }] },
  // (from the maker's own files: 393.2 mm with its end joints; longer than a 256 mm bed, so cut in two)
  'Straight, 48 studs': { version: 1, gaugeStuds: 4, options: { legoTrack: 'print', splitTrack: 'bed' }, routes: [{ name: 'Track', x: 0, y: 0, heading: 0, segs: [{ kind: 'straight', studs: 48 }] }] },
};

/** The ones that are sets: a switch with its adapters. */
export const RANGE2_SETS = Object.keys(RANGE2).filter((n) => / with .* adapters$/.test(n));
