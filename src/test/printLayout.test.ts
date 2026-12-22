import { describe, it, expect } from 'vitest';
import { layoutGrid, mirroredX } from '@/services/render';

const POKER_W = 63.5, POKER_H = 88.9;

describe('layoutGrid', () => {
  it('fits nine poker cards on A4 and centres them (equal margins)', () => {
    const g = layoutGrid(210, 297, POKER_W, POKER_H, 3, 6);
    expect([g.cols, g.rows]).toEqual([3, 3]);
    const right = 210 - (g.x0 + 2 * g.stepX + POKER_W);
    const bottom = 297 - (g.y0 + 2 * g.stepY + POKER_H);
    expect(g.x0).toBeCloseTo(right, 6);
    expect(g.y0).toBeCloseTo(bottom, 6);
    expect(g.x0).toBeCloseTo(6.75, 6);
  });
  it('fits nine on US Letter with a 3 mm margin and 2.5 mm gutter, but only six with the old 6 mm margin', () => {
    expect(layoutGrid(215.9, 279.4, POKER_W, POKER_H, 2.5, 3).rows).toBe(3);
    expect(layoutGrid(215.9, 279.4, POKER_W, POKER_H, 3, 6).rows).toBe(2);
  });
  it('mirrors columns for a long-edge duplex back', () => {
    const g = layoutGrid(210, 297, POKER_W, POKER_H, 3, 6);
    expect(mirroredX(g, 0)).toBeCloseTo(g.x0 + 2 * g.stepX, 6);
    // a back's left edge is where its front's right edge is, reflected on the page centre
    const frontLeft = g.x0;
    expect(210 - (frontLeft + POKER_W)).toBeCloseTo(mirroredX(g, 0), 6);
  });
});
