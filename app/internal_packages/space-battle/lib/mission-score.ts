// Pure scoring rules for Space Battle. Kept free of Mailspring imports so
// they can be unit tested and reasoned about in one place.

export type MissionKind = 'reply' | 'file' | 'read';
export type MissionTier = 'boss' | 'elite' | 'drone';
export type Resolution = 'reply' | 'file' | 'archive';

export interface MissionInput {
  needsReply: boolean; // last message is from someone else
  automated: boolean; // that someone is a robot: noreply, billing, notifications...
  subject: string;
  knownSender: boolean; // you have written to them before
  unfiledSender: boolean; // sender not yet sorted into a Smart Inbox bucket
  unread: boolean;
  starred: boolean;
  participantCount: number;
  messageCount: number;
  snippet: string;
  hoursWaiting: number; // since the last received message
}

export interface ScoredMission {
  score: number;
  tier: MissionTier;
  kind: MissionKind;
  reasons: string[];
}

export const RANKS: { name: string; xp: number }[] = [
  { name: 'Cadet', xp: 0 },
  { name: 'Pilot', xp: 250 },
  { name: 'Wingman', xp: 750 },
  { name: 'Ace', xp: 1750 },
  { name: 'Commander', xp: 3500 },
  { name: 'Admiral', xp: 7000 },
  { name: 'Demon Lord', xp: 15000 },
];

// Local parts that almost never belong to a person who expects an answer.
const AUTOMATED_LOCAL =
  /^(no[-_.]?reply|do[-_.]?not[-_.]?reply|donotreply|notifications?|notify|alerts?|mailer(-daemon)?|postmaster|bounces?|billing|invoices?|fakturace|faktury|newsletters?|news|info|support|hello|team|accounts?|security|system|robot|statements?|updates?|marketing|orders?|receipts?|platby|objednavky)([-+._].*)?$/i;

export function isAutomatedAddress(email: string) {
  const local = (email || '').split('@')[0];
  return AUTOMATED_LOCAL.test(local);
}

// Calendar traffic: RSVPs and invitations are answered in the calendar, not
// by email.
const CALENDAR_SUBJECT =
  /^\s*(accepted|declined|tentative|tentatively accepted|invitation|updated invitation|canceled event|cancelled event|přijato|odmítnuto|nezávazně přijato|pozvánka|aktualizovaná pozvánka|zrušená událost)\b/i;

export function isCalendarNotice(subject: string) {
  return CALENDAR_SUBJECT.test(subject || '');
}

const QUESTION =
  /\?|\b(prosím|prosim|můžeš|muzes|můžete|mohl|could you|can you|please|asap|urgent|urgentní|deadline)\b/i;

export function scoreMission(m: MissionInput): ScoredMission {
  let score = 0;
  const reasons: string[] = [];
  const calendar = isCalendarNotice(m.subject);
  const needsReply = m.needsReply && !m.automated && !calendar;

  if (needsReply) {
    // A one-to-one email is a direct ask; a big CC list much less so. People
    // you already correspond with count double: strangers and shops mostly
    // do not expect an answer even when they write to you directly.
    const direct = m.participantCount <= 2;
    const weight = m.knownSender ? 1 : 0.5;
    score += Math.round((direct ? 50 : 25) * weight);
    if (!m.knownSender) {
      reasons.push('First-time sender');
    } else {
      reasons.push(direct ? 'Waiting for your reply' : 'Reply in a group thread');
    }
  }
  if (calendar) {
    reasons.push('Calendar reply - just clear it');
  } else if (m.automated) {
    score += 8;
    reasons.push('Looks automated - file it');
  } else if (m.unfiledSender) {
    score += 20;
    reasons.push('New sender to file');
  }
  if (m.unread) {
    score += 12;
  }
  if (m.starred) {
    score += 35;
    reasons.push('Starred');
  }
  if (needsReply && QUESTION.test(m.snippet || '')) {
    score += 12;
    reasons.push('They asked something');
  }
  if (m.messageCount >= 3) {
    score += 6;
  }
  // Waiting time raises urgency for people, capped so old mail cannot drown
  // new asks. Robots do not get impatient.
  if (needsReply) {
    const cap = m.knownSender ? 30 : 12;
    score += Math.min(cap, Math.round(Math.max(0, m.hoursWaiting) * 0.6));
    if (m.hoursWaiting >= 48 && m.knownSender) {
      reasons.push(`Waiting ${Math.floor(m.hoursWaiting / 24)} days`);
    }
  }

  const kind: MissionKind = needsReply ? 'reply' : m.automated || m.unfiledSender ? 'file' : 'read';
  return { score, tier: tierFor(score), kind, reasons };
}

export function tierFor(score: number): MissionTier {
  if (score >= 100) return 'boss';
  if (score >= 65) return 'elite';
  return 'drone';
}

const BASE_POINTS: Record<Resolution, number> = { reply: 40, file: 15, archive: 10 };
const TIER_BONUS: Record<MissionTier, number> = { boss: 30, elite: 15, drone: 0 };

// Completing missions in quick succession builds a combo, up to x2.
export const COMBO_WINDOW_MS = 10 * 60 * 1000;

export function comboMultiplier(combo: number) {
  return Math.min(2, 1 + 0.2 * Math.max(0, combo - 1));
}

export function pointsFor(resolution: Resolution, tier: MissionTier, combo: number) {
  return Math.round((BASE_POINTS[resolution] + TIER_BONUS[tier]) * comboMultiplier(combo));
}

export function rankFor(xp: number) {
  let index = 0;
  for (let i = 0; i < RANKS.length; i++) {
    if (xp >= RANKS[i].xp) index = i;
  }
  const current = RANKS[index];
  const next = RANKS[index + 1] || null;
  const progress = next ? (xp - current.xp) / (next.xp - current.xp) : 1;
  return { name: current.name, level: index + 1, next, progress };
}

export function sortMissions<T extends { scored: ScoredMission; lastReceived: number }>(list: T[]) {
  return [...list].sort(
    (a, b) => b.scored.score - a.scored.score || b.lastReceived - a.lastReceived
  );
}
