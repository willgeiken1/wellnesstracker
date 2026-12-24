import json, sys
raw = open(sys.argv[1]).read(); d = json.loads(raw[raw.index('\n') + 1:])
print('=== IPS', sys.argv[1], d.get('procName'), d.get('captureTime')); print(json.dumps({k: d.get(k) for k in ('exception', 'termination', 'asi')})[:3000])
im = d.get('usedImages', [])
def show(fr): print('   ', im[fr['imageIndex']].get('name'), fr.get('symbol'), fr.get('sourceFile', ''), fr.get('sourceLine', ''))
if d.get('lastExceptionBacktrace'): print(' last exception'); [show(f) for f in d['lastExceptionBacktrace'][:30]]
t = d['threads'][d.get('faultingThread', 0)]; print(' thread', t.get('name'), t.get('queue')); [show(f) for f in t['frames'][:45]]
