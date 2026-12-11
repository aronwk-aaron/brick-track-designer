// The tests were written for the first defaults (a solid bed, its underside on the baseplate grid, long track cut to
// fill the print bed): each test file starts from those, so the designs they build don't change under them. The
// defaults the app starts with (like LEGO track: sleepers, 16-stud pieces; the underside on the baseplate grid) are kept in
// APP_DEFAULTS for the tests of them (defaults.test.ts).
import { OPTION_DEFAULTS, type PieceOptions } from '../src/app/design';
import { CROSSING_DEFAULTS } from '../src/geom/crossing';
import { DEFAULTS as TRACK_DEFAULTS } from '../src/geom/track';
import { BASE_DEFAULTS } from '../src/switch/base';

export const APP_DEFAULTS: PieceOptions = { ...OPTION_DEFAULTS };
(globalThis as { APP_DEFAULTS?: PieceOptions }).APP_DEFAULTS = APP_DEFAULTS;
Object.assign(OPTION_DEFAULTS, { sleepers: 'bed', undersideGrid: 'baseplate', splitTrack: 'bed', legoTrack: 'print', axleStuds: 4, bladeStyle: 'simple', antistudFit: 0.06 });
// (the anti-stud fit the geometry tests were written at, where no tube or pin presses a stud: the default is tighter, from
// Aaron's test print, and its tubes are meant to press the studs; APP_DEFAULTS has it)
// (4-stud axles, as the axle joints' tests measure their holes)
Object.assign(TRACK_DEFAULTS, { axleStuds: 4, antistudFit: 0.06 });
Object.assign(CROSSING_DEFAULTS, { antistudFit: 0.06 });
Object.assign(BASE_DEFAULTS, { antistudFit: 0.06 });
