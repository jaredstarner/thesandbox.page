// Rigid bodies for the cairn (planck, a Box2D port). Every stone already on the cairn is static: it
// stays exactly where its placer's browser said it came to rest. Only the stone in your hand moves.
// While held it floats without gravity and is steered toward your pointer, so it still knocks
// against the pile; let go and gravity has it.

// planck's other ES build (the one that also carries its testbed, which goes unused and is shaken
// out), not the module /kaleidoscope/ imports: the same module on two pages makes the bundler split
// it into a shared chunk and rewrite the other page's script.
import { World, Vec2, Polygon, Chain, type Body, type Contact } from 'planck/with-testbed';
import type { Stone } from './_shape';
import { LOST_X, type Hill } from './_hill';

const STEP = 1 / 120;
const DENSITY = 2650;

export interface Impact {
  /** Closing speed at the contact, m/s. */
  speed: number;
  x: number;
  y: number;
  /** Mass of the moving stone, kg per metre of depth. */
  mass: number;
}

export interface Pose {
  x: number;
  y: number;
  a: number;
}

export class Physics {
  readonly world: World;
  private statics = new Map<string, Body>();
  private body: Body | null = null;
  private target: Pose = { x: 0, y: 0, a: 0 };
  private holding = false;
  private acc = 0;
  private still = 0;
  private airborne = 0;
  onImpact: ((hit: Impact) => void) | null = null;

  constructor(private hill: Hill) {
    this.world = new World({ gravity: new Vec2(0, -9.81) });
    const ground = this.world.createBody();
    ground.createFixture(
      new Chain(
        hill.profile.map(([x, y]) => new Vec2(x, y)),
        false,
      ),
      { friction: 0.95 },
    );
    ground.createFixture(new Polygon(hill.slab.map(([x, y]) => new Vec2(x, y))), { friction: 0.9 });
    const p = hill.pillar;
    ground.createFixture(
      new Polygon([
        new Vec2(p.x - p.base / 2, p.y - 0.2),
        new Vec2(p.x + p.base / 2, p.y - 0.2),
        new Vec2(p.x + p.top / 2, p.y + p.h),
        new Vec2(p.x - p.top / 2, p.y + p.h),
      ]),
      { friction: 0.6 },
    );
    this.world.on('begin-contact', (c: Contact) => this.contact(c));
  }

  private contact(c: Contact): void {
    if (!this.onImpact || !this.body) return;
    const a = c.getFixtureA().getBody();
    const b = c.getFixtureB().getBody();
    if (a !== this.body && b !== this.body) return;
    const m = c.getWorldManifold(null);
    if (!m || !m.points.length) return;
    const pt = m.points[0];
    const va = a.getLinearVelocityFromWorldPoint(pt);
    const vb = b.getLinearVelocityFromWorldPoint(pt);
    const speed = Math.abs((vb.x - va.x) * m.normal.x + (vb.y - va.y) * m.normal.y);
    this.onImpact({ speed, x: pt.x, y: pt.y, mass: this.body.getMass() });
  }

  addStatic(id: string, stone: Stone, pose: Pose): void {
    if (this.statics.has(id)) return;
    const body = this.world.createBody({ type: 'static', position: new Vec2(pose.x, pose.y), angle: pose.a });
    body.createFixture(new Polygon(stone.verts.map(([x, y]) => new Vec2(x, y))), { friction: 0.85, restitution: 0.02 });
    this.statics.set(id, body);
  }

  removeStatic(id: string): void {
    const body = this.statics.get(id);
    if (!body) return;
    this.world.destroyBody(body);
    this.statics.delete(id);
  }

  /** Put a stone in your hand at a pose. */
  pickUp(stone: Stone, pose: Pose): void {
    this.drop();
    const body = this.world.createBody({
      type: 'dynamic',
      position: new Vec2(pose.x, pose.y),
      angle: pose.a,
      linearDamping: 0.15,
      angularDamping: 1.6,
      bullet: true,
      allowSleep: true,
    });
    body.createFixture(new Polygon(stone.verts.map(([x, y]) => new Vec2(x, y))), {
      density: DENSITY,
      friction: 0.85,
      restitution: 0.04,
    });
    body.setGravityScale(0);
    this.body = body;
    this.holding = true;
    this.target = { ...pose };
    this.still = 0;
    this.airborne = 0;
  }

  /** Throw the moving stone away entirely. */
  drop(): void {
    if (this.body) this.world.destroyBody(this.body);
    this.body = null;
    this.holding = false;
  }

  steer(pose: Pose): void {
    this.target = { ...pose };
  }

  letGo(): void {
    if (!this.body) return;
    this.holding = false;
    this.body.setGravityScale(1);
    const v = this.body.getLinearVelocity();
    this.body.setLinearVelocity(new Vec2(v.x * 0.3, Math.min(v.y * 0.3, 0)));
    this.body.setAngularVelocity(this.body.getAngularVelocity() * 0.3);
    this.body.setAwake(true);
    this.still = 0;
    this.airborne = 0;
  }

  get pose(): Pose | null {
    if (!this.body) return null;
    const p = this.body.getPosition();
    return { x: p.x, y: p.y, a: this.body.getAngle() };
  }

  get isHolding(): boolean {
    return this.holding;
  }

  /**
   * Advance by dt seconds. Returns 'rest' once a released stone has stopped, 'lost' if it has rolled
   * off the hill, otherwise null.
   */
  step(dt: number): 'rest' | 'lost' | null {
    this.acc = Math.min(this.acc + dt, 0.1);
    let result: 'rest' | 'lost' | null = null;
    while (this.acc >= STEP) {
      this.acc -= STEP;
      if (this.body && this.holding) {
        const p = this.body.getPosition();
        const clamp = (v: number, m: number) => Math.max(-m, Math.min(m, v));
        const vx = clamp((this.target.x - p.x) * 16, 3);
        const vy = clamp((this.target.y - p.y) * 16, 3);
        let da = this.target.a - this.body.getAngle();
        da = Math.atan2(Math.sin(da), Math.cos(da));
        this.body.setLinearVelocity(new Vec2(vx, vy));
        this.body.setAngularVelocity(clamp(da * 12, 6));
        this.body.setAwake(true);
      }
      this.world.step(STEP, 10, 4);
      if (this.body && !this.holding && !result) result = this.watch(STEP);
    }
    return result;
  }

  private watch(dt: number): 'rest' | 'lost' | null {
    const b = this.body;
    if (!b) return null;
    const p = b.getPosition();
    if (Math.abs(p.x) > LOST_X || p.y < this.hill.groundY(p.x) - 0.8) return 'lost';
    const v = b.getLinearVelocity();
    const moving = Math.hypot(v.x, v.y) > 0.015 || Math.abs(b.getAngularVelocity()) > 0.04;
    this.still = moving ? 0 : this.still + dt;
    this.airborne += dt;
    if (!b.isAwake() || this.still > 0.45 || this.airborne > 12) return 'rest';
    return null;
  }

  /** Highest point straight below x, from the top down, for the aiming shadow. */
  surfaceBelow(x: number, fromY: number): number {
    let best = this.hill.groundY(x);
    const p1 = new Vec2(x, fromY);
    const p2 = new Vec2(x, best - 0.01);
    this.world.rayCast(p1, p2, (fixture, point, _normal, fraction) => {
      if (fixture.getBody() === this.body) return -1;
      best = Math.max(best, point.y);
      return fraction;
    });
    return best;
  }

  /** Run a released stone to rest as fast as possible (for building test cairns). */
  settleNow(maxSeconds = 15): 'rest' | 'lost' {
    for (let t = 0; t < maxSeconds; t += STEP) {
      this.world.step(STEP, 10, 4);
      const r = this.watch(STEP);
      if (r) return r;
    }
    return 'rest';
  }
}
