// Fills a running hub with walking players, for looking at a busy room and measuring FPS.
//   npm run bots -- 19 [ws://localhost:2567] [seconds]
import { Client } from "@colyseus/sdk";

const count = Number(process.argv[2]) || 19;
const url = process.argv[3] || "ws://localhost:2567";
const seconds = Number(process.argv[4]) || 600;
const names = ["Splash", "Bubbles", "Finn", "Coral", "Marina", "Wade", "Pearl", "Gill", "Dory", "Squirt"];

const rooms: any[] = [];
for (let i = 0; i < count; i++) {
  const room: any = await new Client(url).joinOrCreate("hub", { name: `${names[i % names.length]}${i + 1}` });
  room.onMessage("*", () => {});
  room.reconnection.enabled = false;
  const b = { x: -4, z: 4, y: 0, vy: 0, yaw: Math.random() * 6, tx: 0, tz: 0, rest: 0 };
  const pick = () => {
    b.tx = -20 + Math.random() * 40;
    b.tz = -20 + Math.random() * 34;
  };
  pick();
  room.timer = setInterval(() => {
    const dt = 0.083;
    b.rest -= dt;
    let speed = 0;
    if (b.rest <= 0) {
      const dx = b.tx - b.x;
      const dz = b.tz - b.z;
      const d = Math.hypot(dx, dz);
      if (d < 1) {
        b.rest = Math.random() * 3;
        pick();
      } else {
        speed = 6.5;
        b.yaw = Math.atan2(dx, dz);
        b.x += (dx / d) * speed * dt;
        b.z += (dz / d) * speed * dt;
        if (b.y === 0 && Math.random() < 0.01) b.vy = 8;
      }
    }
    if (b.vy || b.y) {
      b.y = Math.max(0, b.y + b.vy * dt);
      b.vy = b.y ? b.vy - 22 * dt : 0;
    }
    room.send("move", [b.x, b.y, b.z, b.yaw, speed, Math.sign(b.vy)]);
  }, 83);
  rooms.push(room);
}
console.log(`${rooms.length} bots in ${new Set(rooms.map((r) => r.roomId)).size} room(s)`);
setTimeout(() => {
  for (const r of rooms) {
    clearInterval(r.timer);
    r.leave();
  }
  setTimeout(() => process.exit(0), 500);
}, seconds * 1000);
