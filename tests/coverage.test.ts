import { describe, expect, it } from 'vitest';
import { CELL, CoverageGrid, type Zone } from '../src/engine/coverage';

/** A 300×300 surface with a 3×3 grid of 80×80 key zones (like a three-in-a-row card), 15px apart. */
function card() {
  const g = new CoverageGrid(300, 300);
  const zones: Zone[] = [];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) zones.push({ x: 15 + c * 95, y: 15 + r * 95, w: 80, h: 80 });
  g.setZones(zones);
  return { g, zones };
}

/** Scratch a zone with horizontal strokes covering `share` of its height. */
function scratchZone(g: CoverageGrid, z: Zone, share: number, r = 12) {
  for (let y = z.y + r; y <= z.y + z.h * share; y += r) g.markCapsule(z.x, y, z.x + z.w, y, r);
}

describe('judgement layer: key zones decide, not area', () => {
  it('scratching blank margins never opens anything, however much area it covers', () => {
    const { g } = card();
    // the four gutters and the outer frame
    for (const y of [5, 102, 197, 295]) g.markCapsule(0, y, 300, y, 6);
    for (const x of [5, 102, 197, 295]) g.markCapsule(x, 0, x, 300, 6);
    expect(g.area).toBeGreaterThan(0.2);
    expect(g.dueZones(0.5)).toEqual([]);
    expect(g.allOpen()).toBe(false);
  });

  it('a zone becomes due once its own share crosses the threshold', () => {
    const { g, zones } = card();
    scratchZone(g, zones[4], 0.35);
    expect(g.zoneProgress(4)).toBeLessThan(0.5);
    expect(g.dueZones(0.5)).toEqual([]);
    scratchZone(g, zones[4], 0.75);
    expect(g.zoneProgress(4)).toBeGreaterThanOrEqual(0.5);
    expect(g.dueZones(0.5)).toEqual([4]);
    g.openZone(4);
    expect(g.isOpen(4)).toBe(true);
    expect(g.dueZones(0.5)).toEqual([]);
    // a judgement only: nothing else counts as scratched
    expect(g.zoneProgress(4)).toBeLessThan(1);
    expect(g.zoneProgress(3)).toBeLessThan(0.2);
    expect(g.zoneProgress(5)).toBeLessThan(0.2);
  });

  it('the card opens only when every key zone is open — eight of nine is not enough', () => {
    const { g, zones } = card();
    zones.slice(0, 8).forEach((z, i) => {
      scratchZone(g, z, 0.8);
      g.openZone(i);
    });
    expect(g.area).toBeGreaterThan(0.45);
    expect(g.allOpen()).toBe(false);
    scratchZone(g, zones[8], 0.8);
    for (const i of g.dueZones(0.5)) g.openZone(i);
    expect(g.allOpen()).toBe(true);
  });

  it('keeps open zones open when the surface is re-measured (resize)', () => {
    const { g, zones } = card();
    g.openZone(0);
    const g2 = new CoverageGrid(300, 300);
    g2.setZones(zones, [true]);
    expect(g2.isOpen(0)).toBe(true);
    expect(g2.isOpen(1)).toBe(false);
  });

  it('a zone too small to hold a grid cell is judged by the cell under its centre (never free, never stuck)', () => {
    const g = new CoverageGrid(100, 100);
    // cell centres sit at 3.5, 10.5, 17.5…: this zone falls between them
    g.setZones([{ x: 11, y: 11, w: CELL / 3, h: CELL / 3 }]);
    expect(g.dueZones(0.5)).toEqual([]);
    g.markCapsule(8, 12, 16, 12, 4);
    expect(g.dueZones(0.5)).toEqual([0]);
  });

  it('without zones there is nothing to open (callers fall back to area)', () => {
    const g = new CoverageGrid(100, 100);
    g.markCapsule(0, 50, 100, 50, 60);
    expect(g.area).toBeGreaterThan(0.9);
    expect(g.allOpen()).toBe(false);
    expect(g.hasZones).toBe(false);
  });

  it('a zone too small to own a grid cell is never counted as scratched before it is (hidden or collapsed face)', () => {
    const g = new CoverageGrid(300, 300);
    const zones: Zone[] = [
      { x: 100, y: 100, w: 2, h: 2 }, // smaller than a cell: owns none
      { x: 10, y: 10, w: 80, h: 80 },
    ];
    g.setZones(zones);
    expect(g.zoneProgress(0)).toBe(0);
    scratchZone(g, zones[1], 1);
    expect(g.dueZones(0.5)).toEqual([1]);
    // scratching right over it counts
    g.markCapsule(90, 101, 112, 101, 6);
    expect(g.zoneProgress(0)).toBe(1);
    expect(g.dueZones(0.5)).toEqual([0, 1]);
  });
});
