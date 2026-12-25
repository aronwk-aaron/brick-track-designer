import json,glob,sys
L=lambda t:{r['name']:r for r in (json.load(open(f)) for f in glob.glob(f'{sys.argv[1]}/{t}/*.json'))}
a,b=L('m'),L('f'); out=[n for n in b if n not in a or [p['h'] for p in a[n].get('parts',[])]!=[p['h'] for p in b[n].get('parts',[])] or [p['name'] for p in a[n].get('parts',[])]!=[p['name'] for p in b[n].get('parts',[])] or a[n].get('warnings')!=b[n].get('warnings')]
json.dump(out,open(f'{sys.argv[1]}/names.json','w')); print(len(a),len(b),'changed',out)
