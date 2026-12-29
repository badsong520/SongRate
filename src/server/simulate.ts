import type { ChatEvent } from "../shared/types.js";

const NAMES = [
  "星河旅人",
  "夜航员",
  "奶盖三分糖",
  "Bilibili_07",
  "late_night_fm",
  "阿茶",
  "Kite",
  "像素猫",
  "南风知我意",
  "lowkeybeats",
  "小满",
  "Orbit",
  "青柠气泡",
  "Mika",
  "海边的卡夫卡",
  "Nova",
  "一只修猫",
  "EchoPark",
  "半糖去冰",
  "Rin",
  "北岛来信",
  "Lumen",
  "今晚不熬夜",
  "Pebble",
  "云边有个便利店",
  "Sora",
  "热可可",
  "Vesper",
  "路过的听众",
  "Hana",
];

export function simulateViewers(count = 30): ChatEvent[] {
  const events: ChatEvent[] = [];
  for (let i = 0; i < count; i += 1) {
    const score = weightedScore();
    events.push({
      platform: "mock",
      userId: `sim-${i + 1}`,
      username: NAMES[i % NAMES.length]!,
      message: String(score),
      timestamp: Date.now() + i,
    });
  }
  return events;
}

function weightedScore(): number {
  const roll = Math.random();
  if (roll < 0.08) return 6;
  if (roll < 0.22) return 7;
  if (roll < 0.48) return 8;
  if (roll < 0.78) return 9;
  if (roll < 0.94) return 10;
  return 5;
}
