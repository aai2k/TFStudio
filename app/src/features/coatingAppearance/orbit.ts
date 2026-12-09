import { at, dot, scale, type Vec3 } from './rays.js';

export type OrbitAxis = 'free' | 'x' | 'y' | 'z';
export interface ViewAngles { yawDeg: number; pitchDeg: number; rollDeg: number }
export const radians = (deg: number) => deg * Math.PI / 180;
const degrees = (rad: number) => rad * 180 / Math.PI;

/** Right-handed rotation about a fixed scene axis. */
export function rotationAbout(axis: Exclude<OrbitAxis, 'free'>, angleDeg: number): (v: Vec3) => Vec3 {
  if (angleDeg === 0) return v => v;
  const c = Math.cos(radians(angleDeg)), s = Math.sin(radians(angleDeg));
  if (axis === 'x') return ([x, y, z]) => [x, c * y - s * z, s * y + c * z];
  if (axis === 'y') return ([x, y, z]) => [c * x + s * z, y, -s * x + c * z];
  return ([x, y, z]) => [c * x - s * y, s * x + c * y, z];
}

/** Camera or lamp axes expressed in the part's coordinates. The front normal tilts toward +Y. */
export function directionFrame(azimuth: number, elevation: number, sampleTiltDeg = 0, rollDeg = 0) {
  const az = radians(azimuth), el = radians(elevation), roll = radians(rollDeg);
  const x = Math.sin(az), z = Math.cos(az), y = Math.sin(el), horizontal = Math.cos(el);
  const right: Vec3 = [z, 0, -x], up: Vec3 = [-x * y, horizontal, -z * y];
  const toPart = rotationAbout('x', sampleTiltDeg);
  return {
    forward: toPart([x * horizontal, y, z * horizontal]),
    right: toPart(at(scale(right, Math.cos(roll)), up, Math.sin(roll))),
    up: toPart(at(scale(up, Math.cos(roll)), right, -Math.sin(roll))),
  };
}

export function rotateLockedView(view: ViewAngles, axis: Exclude<OrbitAxis, 'free'>, deltaDeg: number): ViewAngles {
  const initial = directionFrame(view.yawDeg, view.pitchDeg, 0, view.rollDeg);
  const rotate = rotationAbout(axis, deltaDeg);
  const forward = rotate(initial.forward), right = rotate(initial.right);
  const horizontal = Math.hypot(forward[0], forward[2]);
  // At a pole yaw is arbitrary. Carry the stored yaw and recover the orientation from right.
  const yawDeg = horizontal < 1e-12 ? view.yawDeg : degrees(Math.atan2(forward[0], forward[2]));
  const pitchDeg = degrees(Math.atan2(forward[1], horizontal));
  const upright = directionFrame(yawDeg, pitchDeg);
  return { yawDeg, pitchDeg, rollDeg: degrees(Math.atan2(dot(right, upright.up), dot(right, upright.right))) };
}
