// Stage 1, The Old Basin: platforms, short swims. Three ways across.
//   safe   (left)   longest, all hops
//   normal (middle) swims of 5 to 10 m
//   risky  (right)  the straight line, swims of 10 to 18 m
// EDIT ONLY in Dont-swim-backend/src/shared: `npm run sync-shared` copies it into the client.
const HOP = 'jump'

export const basin = {
  hall: { half: 38, length: 120, height: 24, exit: { x: 18, half: 4.6, height: 7.4, wall: 3.2 } },
  platforms: [
    { id: 'shore', x: 0, z: -4.5, w: 76, d: 9 },
    { id: 'far', x: 0, z: -115.5, w: 76, d: 9 },
    // Safe: long rows joined at alternate ends. Swimming straight across saves the walk.
    { id: 's1', lane: 'safe', x: -23, z: -16, w: 22, d: 6 },
    { id: 's1b', lane: 'safe', x: -31, z: -24, w: 7, d: 4 },
    { id: 's2', lane: 'safe', x: -23, z: -32, w: 22, d: 6 },
    { id: 's2b', lane: 'safe', x: -14.5, z: -40, w: 7, d: 4 },
    { id: 's3', lane: 'safe', x: -23, z: -48, w: 22, d: 6 },
    { id: 's3b', lane: 'safe', x: -31, z: -56, w: 7, d: 4 },
    { id: 's4', lane: 'safe', x: -23, z: -64, w: 22, d: 6 },
    { id: 's4b', lane: 'safe', x: -14.5, z: -72, w: 7, d: 4 },
    { id: 's5', lane: 'safe', x: -23, z: -80, w: 22, d: 6 },
    { id: 's5b', lane: 'safe', x: -31, z: -88, w: 7, d: 4 },
    { id: 's6', lane: 'safe', x: -24, z: -96, w: 20, d: 6 },
    { id: 's7', x: -4, z: -94, w: 14, d: 13 },
    { id: 's8', x: 9, z: -104.5, w: 10, d: 7 },
    // Normal: a zigzag up the middle
    { id: 'n1', lane: 'normal', x: -5, z: -18, w: 8, d: 9 },
    { id: 'n2', lane: 'normal', x: 8, z: -36, w: 8, d: 9 },
    { id: 'n3', lane: 'normal', x: -5, z: -55, w: 8, d: 10 },
    { id: 'n4', lane: 'normal', x: 8, z: -74, w: 8, d: 10 },
    // Risky
    { id: 'r1', lane: 'risky', x: 22, z: -27, w: 10, d: 16 },
    { id: 'r2', lane: 'risky', x: 24, z: -50, w: 10, d: 11 },
    { id: 'r3', lane: 'risky', x: 20, z: -77, w: 10, d: 14 },
    { id: 'r4', lane: 'risky', x: 21, z: -104.5, w: 10, d: 5 },
  ],
  columns: [
    { x: -23, z: -40, square: 6 },
    { x: 13.5, z: -53, r: 2.2 },
    { x: -22, z: -88, r: 1.9 },
    { x: 33.5, z: -88, r: 2.4 },
    { x: 33.5, z: -34, r: 2.4 },
  ],
  lamps: [
    { x: 0, z: -22, r: 8 },
    { x: -16, z: -62, r: 9 },
    { x: 18, z: -84, r: 9 },
  ],
  // Black paint on the floor. yaw 0 points along -Z, positive turns left.
  arrows: [
    { x: 0, z: -5, yaw: 0, dashed: true },
    { x: -14, z: -5, yaw: 0.8 },
    { x: 20, z: -5, yaw: -0.1 },
    { x: -22, z: -16, yaw: 1.57, dashed: true },
    { x: -24, z: -32, yaw: -1.57 },
    { x: -22, z: -48, yaw: 1.57 },
    { x: -24, z: -64, yaw: -1.57 },
    { x: -22, z: -80, yaw: 1.57 },
    { x: -24, z: -96, yaw: -1.57 },
    { x: -5, z: -18.5, yaw: -0.5 },
    { x: 8, z: -36, yaw: 0.45 },
    { x: -5, z: -55, yaw: -0.5 },
    { x: 8, z: -74, yaw: 0.6 },
    { x: 22, z: -26, yaw: -0.15 },
    { x: 20, z: -76, yaw: -0.15 },
    { x: -4, z: -94, yaw: -0.9 },
    { x: 18, z: -114.5, yaw: 0 },
  ],
  routes: [
    {
      id: 'safe',
      path: [[-14, -8], [-16, -15, HOP], [-30, -17], [-31, -24, HOP], [-30, -31, HOP], [-16, -33], [-14.5, -40, HOP], [-16, -47, HOP], [-30, -49], [-31, -56, HOP], [-30, -63, HOP], [-16, -65], [-14.5, -72, HOP], [-16, -79, HOP], [-30, -81], [-31, -88, HOP], [-30, -95, HOP], [-16, -96], [-8, -96, HOP], [1, -99], [6, -103, HOP], [12, -107], [13, -112, HOP], [18, -115], [18, -122]],
    },
    {
      id: 'normal',
      path: [[-3, -8], [-4, -15], [-2, -21], [5, -33], [6, -40], [-2, -52], [-2, -59], [5, -71], [6, -78], [0, -89], [2, -99], [6, -103, HOP], [12, -107], [13, -112, HOP], [18, -115], [18, -122]],
    },
    {
      id: 'risky',
      path: [[21, -8], [22, -20], [22, -33], [23, -46], [23, -54], [21, -72], [21, -83], [20, -103], [19, -106], [18, -113], [18, -122]],
    },
  ],
}
