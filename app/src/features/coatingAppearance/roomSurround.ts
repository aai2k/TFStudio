import { srgbByteToLinear } from './imageSampling.js';
import { difference, type Vec3 } from './rays.js';

export interface RoomColors {
  walls: string;
  floor: string;
  ceiling: string;
}

export const defaultRoomColors: RoomColors = { walls: '#c4b8a5', floor: '#776455', ceiling: '#e4e6ed' };

// In sample radii. The enclosure contains the orbit camera and movable lamp.
export const roomHalfSize = [16, 13, 14] as const;

export function linearRoomColor(hex: string): Vec3 {
  const rgb = Number.parseInt(hex.slice(1), 16);
  return [srgbByteToLinear[rgb >> 16]!, srgbByteToLinear[(rgb >> 8) & 255]!, srgbByteToLinear[rgb & 255]!];
}

export function createRoomBoundary(colors: RoomColors, center: Vec3, radius: number, toRoom: (v: Vec3) => Vec3) {
  const [hx, hy, hz] = roomHalfSize;
  const walls = linearRoomColor(colors.walls), floor = linearRoomColor(colors.floor), ceiling = linearRoomColor(colors.ceiling);
  const exit = (o: number, d: number, halfSize: number) =>
    d === 0 ? Infinity : (Math.sign(d) * halfSize * radius - o) / d;
  // Every ray begins inside the box. Its nearest forward plane is the first surface.
  return (origin: Vec3, direction: Vec3) => {
    const [ox, oy, oz] = toRoom(difference(origin, center));
    const [dx, dy, dz] = toRoom(direction);
    const wall = Math.min(exit(ox, dx, hx), exit(oz, dz, hz));
    const horizontal = exit(oy, dy, hy);
    if (horizontal < wall) return { distance: horizontal, color: dy > 0 ? ceiling : floor };
    return { distance: wall, color: walls };
  };
}
