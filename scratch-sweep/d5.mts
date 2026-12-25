import { writeFileSync } from 'node:fs';
const [R] = process.argv.slice(2); const { kernel } = await import(R + '/src/geom/kernel.ts'); const { buildDesign } = await import(R + '/src/app/build.ts'); const { TEMPLATES } = await import(R + '/src/app/design.ts'); const w = await kernel();
const d: any = structuredClone(TEMPLATES['Double pass-through turnout R72 right']); d.options = { ...d.options, ballast: 'ballast', trackBallast: 'apart', printBedX: 150, printBedY: 150 };
const t0 = Date.now(); const b = buildDesign(w, d); console.log(Date.now() - t0, b.pieces.map((p: any) => p.name).join(' ')); writeFileSync('out-d5/d5dbg.json', JSON.stringify((globalThis as any).__d5)); console.log(JSON.stringify((globalThis as any).__d5?.v));
