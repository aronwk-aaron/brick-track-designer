import sys
p=sys.argv[1]+'/src/geom/kernel.ts'; s=open(p).read(); a="  // (its supports with it, flat too; supports false: the part alone)\n"; assert a in s
s=s.replace(a,"  { const v0 = (m as any).volume(), v1 = (out as any).volume(); if (Math.abs(v0 - v1) > 1) (globalThis as any).LOSS?.(m, out, v1 - v0, mesh); }\n"+a); open(p,'w').write(s)
