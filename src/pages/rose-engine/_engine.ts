// The side drawing of the engine: the rosette (or pattern bar, or dividing
// plate) turning with the spindle, and the rubber riding its edge.

import { ROSETTES, wave, type Family, type Pass, type Settings } from './_patterns';

const NS = 'http://www.w3.org/2000/svg';
const CX = 84;
const CY = 75;
const R0 = 56;
const AMP = 4.5;
const TIP_X = CX + R0;

export class EngineDrawing {
  private readonly rosette: SVGPathElement;
  private readonly ticks: SVGGElement;
  private readonly arbor: SVGGElement;
  private readonly spindle: SVGGElement;
  private readonly bar: SVGGElement;
  private readonly barPath: SVGPathElement;
  private readonly rubber: SVGGElement;
  private family: Family = 'rose';
  private lobes = 0;
  private shape: Pass['shape'] = 'round';

  constructor(svg: SVGSVGElement) {
    this.rosette = svg.querySelector('.rosette')!;
    this.ticks = svg.querySelector('.plate-ticks')!;
    this.arbor = svg.querySelector('.arbor-turn')!;
    this.spindle = svg.querySelector('.spindle')!;
    this.bar = svg.querySelector('.bar')!;
    this.barPath = svg.querySelector('.pattern-bar')!;
    this.rubber = svg.querySelector('.rubber')!;
    for (let k = 0; k < 96; k++) {
      const a = (k / 96) * 2 * Math.PI;
      const l = document.createElementNS(NS, 'line');
      const r1 = k % 8 === 0 ? R0 - 9 : R0 - 5;
      l.setAttribute('x1', (R0 * Math.cos(a)).toFixed(2));
      l.setAttribute('y1', (R0 * Math.sin(a)).toFixed(2));
      l.setAttribute('x2', (r1 * Math.cos(a)).toFixed(2));
      l.setAttribute('y2', (r1 * Math.sin(a)).toFixed(2));
      this.ticks.append(l);
    }
  }

  /** Redraw the rosette or bar for new settings. */
  configure(family: Family, s: Settings): void {
    const ros = ROSETTES[s.rosette] ?? ROSETTES[0];
    this.family = family;
    this.lobes = ros.lobes;
    this.shape = ros.shape;
    const amp = ros.lobes === 0 ? 0 : AMP;
    this.spindle.style.display = family === 'line' ? 'none' : '';
    this.bar.style.display = family === 'line' ? '' : 'none';
    this.ticks.style.display = family === 'ray' ? '' : 'none';
    if (family === 'line') return;
    let d = '';
    const n = 720;
    for (let k = 0; k <= n; k++) {
      const a = (k / n) * 2 * Math.PI;
      const r = family === 'ray' ? R0 : R0 + amp * wave(ros.lobes * a, ros.shape)[0];
      // SVG y runs down; draw with y up so the profile matches the cut
      d += `${k ? 'L' : 'M'}${(r * Math.cos(a)).toFixed(2)} ${(-r * Math.sin(a)).toFixed(2)}`;
    }
    this.rosette.setAttribute('d', `${d}Z`);
  }

  /**
   * Pose the drawing for the cut in progress: the spindle's turn (radians, counter-clockwise),
   * the worm's shift for cut i, and, for a straight-line pass, how far along the bar has slid.
   */
  pose(pass: Pass | undefined, i: number, spin: number, along: number): void {
    if (!pass) return;
    const deg = (-spin * 180) / Math.PI;
    let reading: number;
    if (this.family === 'line') {
      // A vertical bar whose right edge carries the waves, sliding past the rubber.
      const slide = (along - 0.5) * 120;
      const amp = this.lobes === 0 ? 0 : AMP;
      const k = (this.lobes * 2 * Math.PI) / 240;
      let d = `M 30 -5`;
      for (let y = -5; y <= 155; y += 2) {
        const x = TIP_X + amp * wave(k * (y - CY + slide) + i * pass.phaseStep, this.shape)[0];
        d += `L${x.toFixed(2)} ${y}`;
      }
      d += 'L 30 155 Z';
      this.barPath.setAttribute('d', d);
      reading = amp * wave(k * slide + i * pass.phaseStep, this.shape)[0];
    } else if (this.family === 'ray') {
      this.spindle.setAttribute('transform', `translate(${CX} ${CY}) rotate(${deg.toFixed(3)})`);
      this.arbor.removeAttribute('transform');
      reading = 0;
    } else {
      const shift = this.lobes ? (i * pass.phaseStep) / this.lobes : 0;
      const rosDeg = (-(spin - shift) * 180) / Math.PI;
      this.spindle.setAttribute('transform', `translate(${CX} ${CY})`);
      this.rosette.setAttribute('transform', `rotate(${rosDeg.toFixed(3)})`);
      this.arbor.setAttribute('transform', `rotate(${deg.toFixed(3)})`);
      reading = this.lobes ? AMP * wave(this.lobes * -spin + i * pass.phaseStep, this.shape)[0] : 0;
    }
    if (this.family !== 'rose') this.rosette.removeAttribute('transform');
    this.rubber.setAttribute('transform', `translate(${(TIP_X + reading).toFixed(2)} ${CY})`);
  }
}
