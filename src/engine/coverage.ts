/**
 * The judgement layer of a scratch card, kept apart from the display layer (the painted foil).
 *
 * Where the cover has been scratched is tracked on a coarse grid computed from stroke geometry.
 * On top of that grid sit "key zones": boxes fitted to the card's information itself (each symbol
 * glyph, number, amount…). A zone counts as uncovered once enough of it has been scratched, and the
 * card counts as scratched only when every key zone is — scratching blank margins never opens a
 * card. The judgement changes nothing on screen: what the player scratched is what shows.
 *
 * Pure: no DOM, no canvas, so it is unit-tested directly.
 */

export interface Zone {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** CSS px per grid cell. */
export const CELL = 7;

export class CoverageGrid {
  readonly gw: number;
  readonly gh: number;
  private grid: Uint8Array;
  private cleared = 0;
  /** grid cell -> zone index, or -1 */
  private zoneOf: Int16Array;
  private zoneTotal: number[] = [];
  private zoneCleared: number[] = [];
  private zoneOpen: boolean[] = [];
  /** for a zone too small to own a cell: the cell under its centre (judged by that cell alone) */
  private zoneCenter: number[] = [];
  zones: Zone[] = [];

  constructor(
    readonly w: number,
    readonly h: number,
  ) {
    this.gw = Math.max(1, Math.ceil(w / CELL));
    this.gh = Math.max(1, Math.ceil(h / CELL));
    this.grid = new Uint8Array(this.gw * this.gh);
    this.zoneOf = new Int16Array(this.gw * this.gh).fill(-1);
  }

  /** Share of the whole surface that has been scratched (display information only). */
  get area(): number {
    return this.cleared / this.grid.length;
  }

  get hasZones(): boolean {
    return this.zones.length > 0;
  }

  get openCount(): number {
    return this.zoneOpen.filter(Boolean).length;
  }

  isOpen(i: number): boolean {
    return !!this.zoneOpen[i];
  }

  /** True once every key zone is open (false when there are no zones). */
  allOpen(): boolean {
    return this.zones.length > 0 && this.zoneOpen.every(Boolean);
  }

  /** Scratched share of one zone. A zone too small to own a grid cell is judged by the cell under its
   *  centre, so it is never counted as scratched before the player has actually scratched there. */
  zoneProgress(i: number): number {
    const total = this.zoneTotal[i];
    if (total) return this.zoneCleared[i] / total;
    const c = this.zoneCenter[i];
    return c >= 0 && this.grid[c] ? 1 : 0;
  }

  /**
   * Define the key zones (CSS px in surface space). `open` carries over which zones were
   * already uncovered (e.g. after a resize). A zone owns the grid cells whose centres lie inside it.
   */
  setZones(zones: Zone[], open: boolean[] = []) {
    this.zones = zones;
    this.zoneOf.fill(-1);
    this.zoneTotal = zones.map(() => 0);
    this.zoneCleared = zones.map(() => 0);
    this.zoneOpen = zones.map((_, i) => !!open[i]);
    this.zoneCenter = zones.map(() => -1);
    zones.forEach((z, i) => {
      const x0 = Math.max(0, Math.ceil(z.x / CELL - 0.5));
      const x1 = Math.min(this.gw - 1, Math.floor((z.x + z.w) / CELL - 0.5));
      const y0 = Math.max(0, Math.ceil(z.y / CELL - 0.5));
      const y1 = Math.min(this.gh - 1, Math.floor((z.y + z.h) / CELL - 0.5));
      for (let gy = y0; gy <= y1; gy++) {
        for (let gx = x0; gx <= x1; gx++) {
          const idx = gy * this.gw + gx;
          if (this.zoneOf[idx] !== -1) continue; // overlapping zones: first one owns the cell
          this.zoneOf[idx] = i;
          this.zoneTotal[i]++;
          if (this.grid[idx]) this.zoneCleared[i]++;
        }
      }
      if (this.zoneTotal[i] === 0) {
        const gx = Math.min(this.gw - 1, Math.max(0, Math.floor((z.x + z.w / 2) / CELL)));
        const gy = Math.min(this.gh - 1, Math.max(0, Math.floor((z.y + z.h / 2) / CELL)));
        this.zoneCenter[i] = gy * this.gw + gx;
      }
    });
  }

  /** Mark cells whose centre lies within the brush's swept capsule. Returns how many were new. */
  markCapsule(x0: number, y0: number, x1: number, y1: number, r: number): number {
    const minX = Math.max(0, Math.floor((Math.min(x0, x1) - r) / CELL));
    const maxX = Math.min(this.gw - 1, Math.floor((Math.max(x0, x1) + r) / CELL));
    const minY = Math.max(0, Math.floor((Math.min(y0, y1) - r) / CELL));
    const maxY = Math.min(this.gh - 1, Math.floor((Math.max(y0, y1) + r) / CELL));
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len2 = dx * dx + dy * dy || 1e-9;
    const r2 = r * r;
    let fresh = 0;
    for (let gy = minY; gy <= maxY; gy++) {
      const cy = (gy + 0.5) * CELL;
      for (let gx = minX; gx <= maxX; gx++) {
        const idx = gy * this.gw + gx;
        if (this.grid[idx]) continue;
        const cx = (gx + 0.5) * CELL;
        let t = ((cx - x0) * dx + (cy - y0) * dy) / len2;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const px = x0 + t * dx - cx;
        const py = y0 + t * dy - cy;
        if (px * px + py * py <= r2) {
          this.clearCell(idx);
          fresh++;
        }
      }
    }
    return fresh;
  }

  /** Zones that have crossed the threshold but are not open yet. */
  dueZones(threshold: number): number[] {
    const due: number[] = [];
    this.zones.forEach((_, i) => {
      if (!this.zoneOpen[i] && this.zoneProgress(i) >= threshold) due.push(i);
    });
    return due;
  }

  /** Record that a zone has been uncovered (a judgement only: nothing is erased). */
  openZone(i: number) {
    this.zoneOpen[i] = true;
  }

  private clearCell(idx: number) {
    this.grid[idx] = 1;
    this.cleared++;
    const z = this.zoneOf[idx];
    if (z >= 0) this.zoneCleared[z]++;
  }
}
