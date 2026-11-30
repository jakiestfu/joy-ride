import {
  magnitude,
  plus,
  rotate,
  times,
  v,
  type Simulation,
  type Vec2,
} from '../../vehicle/simulation';
import { wheelVisualSize } from '../../vehicle/wheel-visual';
import { PresentedFrameRate } from '../../game/presented-frame-rate';
import type { FluidQuality } from '../fluid/fluid-config';

type DiagnosticInfo = {
  width: number;
  rocketState: string;
  gunState: string;
  bulletCount: number;
  fluidEngine: string;
  quality: FluidQuality;
  fluidCols: number;
  fluidRows: number;
  fireCols: number;
  fireRows: number;
  groundedFireCount: number;
};

export class CarDiagnostics {
  private readonly frameRate = new PresentedFrameRate();

  captureState() {
    return this.frameRate.captureState();
  }

  restoreState(state: ReturnType<CarDiagnostics['captureState']>) {
    this.frameRate.restoreState(state);
  }

  draw(
    ctx: CanvasRenderingContext2D,
    sim: Simulation,
    time: number,
    screen: (point: Vec2) => Vec2,
    info: DiagnosticInfo,
  ) {
    const c = ctx,
      body = sim.body;
    const fps = this.frameRate.sample(time);
    c.save();
    const wheel = wheelVisualSize(sim.car.preset);
    for (const tire of sim.car.tires) {
      const p = screen(body.world(tire.local));
      c.strokeStyle = tire.front ? '#00dcff' : '#ffae31';
      c.lineWidth = 2;
      const corners = [
        v(-wheel.length / 2, -wheel.width / 2),
        v(wheel.length / 2, -wheel.width / 2),
        v(wheel.length / 2, wheel.width / 2),
        v(-wheel.length / 2, wheel.width / 2),
      ].map((corner) => screen(body.world(plus(tire.local, rotate(corner, tire.angle)))));
      c.beginPath();
      corners.forEach((corner, index) =>
        index ? c.lineTo(corner.x, corner.y) : c.moveTo(corner.x, corner.y),
      );
      c.closePath();
      c.stroke();
      c.beginPath();
      c.arc(p.x, p.y, 4, 0, Math.PI * 2);
      c.stroke();
      c.beginPath();
      c.moveTo(p.x - 7, p.y);
      c.lineTo(p.x + 7, p.y);
      c.moveTo(p.x, p.y - 7);
      c.lineTo(p.x, p.y + 7);
      c.stroke();
      c.font = 'bold 10px ui-monospace, SFMono-Regular, monospace';
      c.fillStyle = tire.front ? '#007e91' : '#895000';
      c.fillText(
        `${tire.front ? 'F' : 'R'}${tire.local.y > 0 ? 'L' : 'R'}` +
          `${tire.skidding ? ' SKID' : ''}`,
        p.x + 8,
        p.y - 8,
      );
    }
    const center = screen(body.position);
    const arrow = (direction: Vec2, color: string, length: number) => {
      const end = plus(center, times(direction, length));
      c.strokeStyle = color;
      c.fillStyle = color;
      c.lineWidth = 2.5;
      c.beginPath();
      c.moveTo(center.x, center.y);
      c.lineTo(end.x, end.y);
      c.stroke();
      const angle = Math.atan2(direction.y, direction.x);
      c.beginPath();
      c.moveTo(end.x, end.y);
      c.lineTo(end.x - Math.cos(angle - 0.5) * 9, end.y - Math.sin(angle - 0.5) * 9);
      c.lineTo(end.x - Math.cos(angle + 0.5) * 9, end.y - Math.sin(angle + 0.5) * 9);
      c.closePath();
      c.fill();
    };
    arrow(v(Math.cos(body.angle), -Math.sin(body.angle)), '#00c4df', 67);
    const speed = magnitude(body.velocity);
    if (speed > 0.2)
      arrow(
        v(body.velocity.x / speed, -body.velocity.y / speed),
        '#f05bd6',
        48 + Math.min(32, speed),
      );
    const heading = Math.atan2(body.velocity.y, body.velocity.x);
    const slip = Math.atan2(Math.sin(body.angle - heading), Math.cos(body.angle - heading));
    const frontGrip = Math.max(
      ...sim.car.tires.filter((t) => t.front).map((t) => t.gripUtilization),
    );
    const rearGrip = Math.max(
      ...sim.car.tires.filter((t) => !t.front).map((t) => t.gripUtilization),
    );
    const tireLine = sim.car.tires
      .map(
        (tire) =>
          `${tire.front ? 'F' : 'R'}${tire.local.y > 0 ? 'L' : 'R'} ` +
          `${tire.slipSpeedMps.toFixed(1)}${tire.skidding ? '*' : ''}`,
      )
      .join('  ');
    const lines = [
      `${sim.car.preset.name} · ${(speed * 3.6).toFixed(0)} km/h · ${Math.round(fps)} FPS`,
      `input T ${sim.lastInput.throttle}  S ${sim.lastInput.steer}  brake ${Number(sim.lastInput.action)}`,
      `body ${Math.round((body.angle * 180) / Math.PI)}°  travel ${Math.round((heading * 180) / Math.PI)}°  slip ${Math.round((slip * 180) / Math.PI)}°`,
      `front load ${(sim.car.frontLoadFraction * 100).toFixed(0)}%  burnout ${Number(sim.car.burnout)}  charge ${sim.car.boostCharge.toFixed(2)}`,
      `grip use F ${frontGrip.toFixed(2)}  R ${rearGrip.toFixed(2)}  drift ${Number(sim.car.drifting)}  donut ${Number(sim.car.donuting)}`,
      `drift ${Number(sim.car.fastDrifting)}  countersteer ${Number(sim.car.countersteering)}`,
      `roof rocket ${info.rocketState}`,
      `side guns ${info.gunState} · ${info.bulletCount} bullets`,
      `tire slip m/s  ${tireLine}`,
      `fluid ${info.fluidEngine} ${info.quality} ${info.fluidCols}×${info.fluidRows}`,
      `shared fire ${info.fireCols}×${info.fireRows} · ${info.groundedFireCount} grounded sources`,
      'cyan = nose/shape  pink = travel  amber = walls',
      'wheel cyan = front  wheel amber = rear  violet = letters',
    ];
    c.fillStyle = 'rgba(10, 21, 24, 0.87)';
    c.fillRect(12, 88, Math.min(430, info.width - 24), lines.length * 18 + 18);
    c.font = '12px ui-monospace, SFMono-Regular, monospace';
    c.fillStyle = '#f1f5f3';
    lines.forEach((line, index) => c.fillText(line, 22, 110 + index * 18));
    c.restore();
  }
}
