import { DATA_ROWS, DATA_W, GNX, GNY, blend, contour, curtainMesh, gridOf } from '../src/features/home/hero/aurora-curtain';
import { field, fieldData, isolines, type Triple } from '../src/features/home/hero/field';
import { fit, place } from '../src/features/home/hero/camera';

// The Aurora map's curtains, built from per-day grids so two days can be blended and contoured afresh (Shift, mockup v27).
const DAYS: Triple[] = [[0.4, 0.62, 1], [1, 1, 1], [0, 0.5, 0.8], [0.2, 0, 0], [0.9, 0.3, 0.55]];

describe('the Aurora curtains', () => {
  test.each(DAYS)('a day traces the same isolines as the field itself (%p)', (...v) => {
    const values = v as unknown as Triple, d = fieldData(values), L = 9;
    const iso = isolines({ L, nx: GNX, ny: GNY, smooth: 2, fn: (x, y) => field(x, y, d) });
    const C = contour(gridOf(values), L, 2);
    const want = iso.flatMap(lv => lv.lines.filter(l => l.pts.length >= 6).map(l => l.pts.length / 2));
    const got = Array.from(C.len.slice(0, C.lines));
    expect(got.reduce((a, b) => a + b, 0)).toBe(want.reduce((a, b) => a + b, 0));
    expect(C.lines).toBe(want.length);
  });
  test('the blend of two days is each day at its ends, and moves between them', () => {
    const A = gridOf(DAYS[0]), B = gridOf(DAYS[1]);
    expect(Array.from(blend(A, B, 0).g)).toEqual(Array.from(A.g));
    expect(Array.from(blend(A, B, 1).g)).toEqual(Array.from(B.g));
    const mid = blend(A, B, 0.5).g, i = A.g.length >> 1;
    expect(mid[i]).toBeCloseTo((A.g[i] + B.g[i]) / 2, 6);
  });
  test('the mesh is one strip of finite points with its shading data in step', () => {
    const w = 393, f = fit(w, 352), cam = place(f.camD, f.camTy, 0, w, 352);
    const A = gridOf(DAYS[0]), B = gridOf(DAYS[2]), G = blend(A, B, 0.4), C = contour(G, 9);
    const M = curtainMesh(G, C, cam, { uT: 2, phase: 4.1, fade: 1, sprout: 0.96 });
    expect(M.nv).toBeGreaterThan(2 * C.n);
    expect(M.pos.length).toBeGreaterThanOrEqual(M.nv * 2);
    for (let i = 0; i < M.nv * 2; i++) { expect(Number.isFinite(M.pos[i])).toBe(true); expect(Number.isFinite(M.tex[i])).toBe(true); }
    expect(M.dataW).toBeLessThanOrEqual(DATA_W);
    expect(M.dataH % DATA_ROWS).toBe(0);
    expect(M.data.length).toBe(M.dataW * M.dataH);
  });
});
