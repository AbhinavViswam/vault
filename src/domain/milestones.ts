/** Moments worth celebrating. Pure and unit-tested; each has a stable id so it's shown once. */

export type Milestone = { id: string; emoji: string; title: string; message: string };

export const STREAK_MILESTONES = [7, 30, 100, 365];

type Input = {
  today: string;
  goals: { id: number; name: string; emoji: string; target: number; saved: number }[];
  investments: { id: number; name: string; emoji: string; matured: boolean; value: number; gain: number }[];
  streak: { current: number };
  /** Formats minor units as money. */
  fmt: (minor: number) => string;
};

function addDays(iso: string, n: number) {
  const [y, m, d] = iso.split('-').map(Number);
  const t = new Date(y, m - 1, d + n);
  const pad = (x: number) => String(x).padStart(2, '0');
  return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`;
}

export function findMilestones({ today, goals, investments, streak, fmt }: Input): Milestone[] {
  const out: Milestone[] = [];

  for (const g of goals) {
    if (g.target > 0 && g.saved >= g.target) {
      out.push({
        id: `goal:${g.id}`,
        emoji: g.emoji,
        title: 'Goal reached!',
        message: `You saved ${fmt(g.target)} for ${g.name}. That took real discipline — enjoy it.`,
      });
    }
  }

  for (const i of investments) {
    if (i.matured) {
      out.push({
        id: `matured:${i.id}`,
        emoji: i.emoji,
        title: `${i.name} has matured`,
        message: `It’s now worth ${fmt(i.value)}${i.gain > 0 ? ` — you earned ${fmt(i.gain)} in interest` : ''}. Renew it or put it towards a goal.`,
      });
    }
  }

  // Streak milestones: keyed by the day the streak started, so a new streak can earn them again.
  const reached = STREAK_MILESTONES.filter((n) => streak.current >= n).pop();
  if (reached) {
    const startedOn = addDays(today, -(streak.current - 1));
    out.push({
      id: `streak:${reached}:${startedOn}`,
      emoji: '🔥',
      title: `${reached}-day streak!`,
      message:
        reached >= 30
          ? `${reached} days of tracking in a row. This is how money habits are built.`
          : 'A full week of logging every day. Keep the flame going!',
    });
  }

  return out;
}

/** Milestones not shown yet. */
export function unseen(milestones: Milestone[], seen: string[]) {
  const s = new Set(seen);
  return milestones.filter((m) => !s.has(m.id));
}
