// Narrow gauge's points have both blades on one plate (switch/base.ts joinedPoints). As prototype blades each closes tight
// under its stock rail's undercut head: the second one's stock rail had no undercut, and the blade stood 55 to 143 mm3 in
// it. Tucked in on both sides, the pair goes on with the points half way over (assembly.shared.ts putTogether).
import { describe, it } from 'vitest';
import { type PieceOptions, TEMPLATES } from '../src/app/design';
import { goesTogether } from './assembled.shared';

describe('narrow gauge\'s prototype blades', { timeout: 600000 }, () => {
  for (const more of [{}, { ballast: 'ballast' }] as Partial<PieceOptions>[])
    for (const name of ['Narrow-gauge switch R36 left', 'Narrow-gauge switch R36 right, lever on the branch side', 'Narrow-gauge switch R84 right', 'Narrow-gauge wye R36'])
      it(`${name}${more.ballast ? ' on ballast' : ''}: goes together, both blades clear of their stock rails all the way over`, async () => {
        const d = structuredClone(TEMPLATES[name]);
        await goesTogether(name, { ...d, options: { ...d.options, ...more, bladeStyle: 'prototype' } });
      });
});
