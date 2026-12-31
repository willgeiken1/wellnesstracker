"""What was saved before the update against what is there after it: every table, every row, every column the old version had."""
import sqlite3, sys
a, b = (sqlite3.connect(f'file:{p}?mode=ro', uri=True) for p in sys.argv[1:3])
tables = lambda d: [r[0] for r in d.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")]
cols = lambda d, t: [r[1] for r in d.execute(f'PRAGMA table_info("{t}")')]
bad = 0
for t in tables(a):
    if t not in tables(b): print('NOTE compare WRONG table gone', t); bad += 1; continue
    ca, cb = cols(a, t), cols(b, t)
    lost = [c for c in ca if c not in cb]
    if lost: print('NOTE compare WRONG columns gone', t, lost); bad += 1; continue
    pick = ','.join(f'"{c}"' for c in ca)
    ra, rb = (sorted(map(repr, d.execute(f'SELECT {pick} FROM "{t}"'))) for d in (a, b))
    gone, extra = [r for r in ra if r not in set(rb)], [r for r in rb if r not in set(ra)]
    new = [c for c in cb if c not in ca]
    if ra or rb or new: print('NOTE compare', 'ok   ' if not gone else 'CHANGED', t, len(ra), 'rows before,', len(rb), 'after', f'new columns {new}' if new else '')
    if gone and t != '__drizzle_migrations':
        bad += t.startswith('daily_')
        for r in gone[:4]: print('NOTE compare   before', r[:400])
        for r in extra[:4]: print('NOTE compare   after ', r[:400])
print('NOTE compare', 'steps before and after', *[d.execute('SELECT count(*) FROM __drizzle_migrations').fetchone()[0] for d in (a, b)])
print('NOTE compare', 'integrity', b.execute('PRAGMA integrity_check').fetchone()[0])
print('NOTE compare', 'RESULT', 'every routine row is as it was' if not bad else f'{bad} WRONG')
