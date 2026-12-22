// The switches', the monorail's and the test prints' templates go together (assembled.shared.ts).
import { describe, it } from 'vitest';
import { TEMPLATES } from '../src/app/design';
import { assembledSuite, goesTogether } from './assembled.shared';

describe('templates go together: switches, monorail, test prints', { timeout: 1200000 }, () => assembledSuite(['Switches', 'Monorail', 'Test prints']));

// (its base cut in two for the bed: the pegs were tight over the whole height of the buddy, too much to push together)
describe('a LEGO switch printed on ballast', { timeout: 600000 }, () => {
  for (const ballast of ['ballast', 'buddy'] as const) for (const name of ['Left switch (LEGO)', 'Right switch (LEGO)'])
    it(`${name}, ${ballast}: goes together`, async () => {
      const d = structuredClone(TEMPLATES[name]);
      await goesTogether(name, { ...d, options: { ...d.options, legoTrack: 'print', ballast } });
    });
});
