import MailspringStore from 'mailspring-store';
import {
  Actions,
  AccountStore,
  CategoryStore,
  Contact,
  DatabaseStore,
  DatabaseChangeRecord,
  Message,
  SmartInbox,
  TaskFactory,
  Thread,
  Utils,
} from 'mailspring-exports';
import { SmartInboxBucket } from '../../../src/flux/models/smart-inbox';
import { senderCategoryStore } from '../../smart-inbox/lib/sender-category-store';
import AgentReplyStore from '../../agent-reply/lib/agent-reply-store';
import { AgentPreset } from '../../agent-reply/lib/agent-prompt';
import {
  COMBO_WINDOW_MS,
  MissionTier,
  Resolution,
  ScoredMission,
  isAutomatedAddress,
  pointsFor,
  scoreMission,
  sortMissions,
} from './mission-score';

const STATS_KEY = 'core.spaceBattle.stats';
const CANDIDATE_LIMIT = 300;
const WINDOW_DAYS = 21;
const REFRESH_DEBOUNCE_MS = 700;
// More missions than this leaving the board in one go is a bulk action
// (select-all archive, Archive all), not that many fights won: it earns a
// small flat amount and does not feed the combo.
const BULK_THRESHOLD = 5;
const BULK_POINTS_EACH = 2;

export interface Mission {
  thread: Thread;
  accountId: string;
  suggestBucket: SmartInboxBucket; // where a file mission most likely belongs
  scored: ScoredMission;
  lastReceived: number;
  senderName: string;
}

export interface BattleStats {
  xp: number;
  combo: number;
  bestCombo: number;
  lastCompletionAt: number;
  day: string;
  dayCleared: number;
  dayXp: number;
}

export interface Award {
  id: number;
  count: number;
  points: number;
  resolution: Resolution;
  tier: MissionTier;
  combo: number;
  subject: string;
}

const EMPTY_STATS: BattleStats = {
  xp: 0,
  combo: 0,
  bestCombo: 0,
  lastCompletionAt: 0,
  day: '',
  dayCleared: 0,
  dayXp: 0,
};

function today() {
  return new Date().toISOString().slice(0, 10);
}

function isMe(email: string) {
  return !!AccountStore.accountForEmail(email);
}

function needsReply(thread: Thread) {
  const received = thread.lastMessageReceivedTimestamp?.getTime() || 0;
  const sent = thread.lastMessageSentTimestamp?.getTime() || 0;
  return received > sent;
}

function displaySender(thread: Thread) {
  const other = (thread.participants || []).find((p) => p.email && !isMe(p.email));
  return other ? other.name || other.email : '';
}

/**
 * Turns the inbox into missions: threads that need a reply, a filing
 * decision, or a first look. Watches the database, and when a mission
 * disappears because the user replied, filed or archived it, awards XP.
 */
class BattleStore extends MailspringStore {
  private _missions: Mission[] = [];
  private _known = new Map<string, Mission>();
  private _loaded = false;
  private _timer: NodeJS.Timeout | null = null;
  private _lastAward: Award | null = null;
  private _refreshing = false;
  private _refreshAgain = false;
  private _awardSeq = 0;

  activate() {
    this.listenTo(DatabaseStore, this._onDatabaseChanged);
    this._refresh();
  }

  missions() {
    return this._missions;
  }

  loaded() {
    return this._loaded;
  }

  lastAward() {
    return this._lastAward;
  }

  stats(): BattleStats {
    const stored = { ...EMPTY_STATS, ...(AppEnv.config.get(STATS_KEY) || {}) };
    if (stored.day !== today()) {
      stored.dayCleared = 0;
      stored.dayXp = 0;
    }
    if (Date.now() - stored.lastCompletionAt > COMBO_WINDOW_MS) {
      stored.combo = 0;
    }
    return stored;
  }

  // ── Actions offered on a mission card ──

  async reply(thread: Thread) {
    const message = await this._latestIncoming(thread);
    if (!message) return;
    Actions.composeReply({ thread, message, type: 'reply', behavior: 'prefer-existing' });
  }

  async aiReply(thread: Thread, preset: AgentPreset | null) {
    const message = await this._latestIncoming(thread);
    if (!message) return;
    AgentReplyStore.draftReply(thread, {
      messageId: message.id,
      preset,
      customInstruction: '',
      replyType: 'reply',
    });
  }

  async file(thread: Thread, bucket: SmartInboxBucket) {
    const message = await this._latestIncoming(thread);
    const from = message && message.from && message.from[0];
    if (!from) return;
    senderCategoryStore.fileSender([thread], from.email, bucket, false);
  }

  archive(thread: Thread) {
    Actions.queueTasks(
      TaskFactory.tasksForArchiving({ threads: [thread], source: 'Space Battle' })
    );
  }

  open(thread: Thread) {
    Actions.popSheet();
    Actions.setFocus({ collection: 'thread', item: thread });
  }

  // ── Internals ──

  private async _latestIncoming(thread: Thread) {
    const messages = await DatabaseStore.findAll<Message>(Message, { threadId: thread.id })
      .order(Message.attributes.date.descending())
      .limit(20);
    return messages.find((m) => !m.draft && m.from && m.from[0] && !isMe(m.from[0].email)) || null;
  }

  _onDatabaseChanged = (record: DatabaseChangeRecord<any>) => {
    if (record.objectClass !== Thread.name) return;
    if (this._timer) clearTimeout(this._timer);
    this._timer = setTimeout(() => this._refresh(), REFRESH_DEBOUNCE_MS);
  };

  // The main inbox ('wanted' now includes unfiled senders), newest first.
  private async _candidates() {
    const inboxIds = CategoryStore.getCategoriesWithRoles(AccountStore.accountIds(), 'inbox').map(
      (c) => c.id
    );
    if (inboxIds.length === 0) return [];
    const since = new Date(Date.now() - WINDOW_DAYS * 24 * 3600 * 1000);
    const query = DatabaseStore.findAll<Thread>(Thread)
      .where([
        Thread.attributes.categories.containsAny(inboxIds),
        Thread.attributes.lastMessageReceivedTimestamp.greaterThan(since),
      ])
      .where({ inAllMail: true })
      .order(Thread.attributes.lastMessageReceivedTimestamp.descending())
      .limit(CANDIDATE_LIMIT);
    SmartInbox.applySmartInboxMatcher(query, 'wanted');
    return query;
  }

  // One query for the newest received message of every candidate thread:
  // the sender decides whether a human is waiting, and the recipient count
  // whether it was a direct ask.
  private async _latestIncomingByThread(threads: Thread[]) {
    const byThread = new Map<string, Message>();
    if (threads.length === 0) return byThread;
    const messages = await DatabaseStore.findAll<Message>(Message)
      .where([Message.attributes.threadId.in(threads.map((t) => t.id))])
      .order(Message.attributes.date.descending());
    for (const message of messages) {
      const from = message.from && message.from[0];
      if (message.draft || !from || isMe(from.email) || byThread.has(message.threadId)) continue;
      byThread.set(message.threadId, message);
    }
    return byThread;
  }

  // Senders you have written to before (mailsync counts them in refs).
  private async _knownSenders(messages: Message[]) {
    const emails = [
      ...new Set(
        messages
          .map((m) => (m.from && m.from[0] ? m.from[0].email.toLowerCase() : ''))
          .filter(Boolean)
      ),
    ];
    if (emails.length === 0) return new Set<string>();
    const contacts = await DatabaseStore.findAll<Contact>(Contact).where([
      Contact.attributes.email.in(emails),
    ]);
    return new Set(contacts.filter((c) => c.refs > 0).map((c) => c.email.toLowerCase()));
  }

  private _toMission(
    thread: Thread,
    bucket: SmartInboxBucket,
    latest: Message | undefined,
    known: Set<string>
  ): Mission | null {
    const reply = needsReply(thread);
    const unfiled = bucket === 'new';
    if (!reply && !unfiled && !thread.unread) return null;
    const from = latest && latest.from && latest.from[0];
    // Bulk mail carries List-Unsubscribe; other robots have tell-tale addresses.
    const newsletter = !!latest && !!(latest.listUnsubscribe || latest.listUnsubscribePost);
    const automated =
      newsletter ||
      (!!from && (isAutomatedAddress(from.email) || Utils.likelyNonHumanEmail(from.email)));
    const lastReceived = thread.lastMessageReceivedTimestamp?.getTime() || 0;
    const recipients = latest ? (latest.to || []).length + (latest.cc || []).length : 0;
    const scored = scoreMission({
      needsReply: reply,
      automated,
      subject: thread.subject || '',
      knownSender: !!from && known.has(from.email.toLowerCase()),
      unfiledSender: unfiled,
      unread: !!thread.unread,
      starred: !!thread.starred,
      participantCount: recipients ? recipients + 1 : (thread.participants || []).length,
      messageCount: 1,
      snippet: thread.snippet || '',
      hoursWaiting: (Date.now() - lastReceived) / 3600000,
    });
    const senderName = from ? from.name || from.email : displaySender(thread);
    const suggestBucket: SmartInboxBucket = newsletter ? 'newsletter' : 'notification';
    return { thread, accountId: thread.accountId, scored, lastReceived, senderName, suggestBucket };
  }

  // One refresh at a time: a burst of changes (archiving many threads) used
  // to start overlapping refreshes that compared against a stale board, so
  // missions lingered or were judged twice. Changes that arrive meanwhile
  // schedule exactly one more run.
  private async _refresh() {
    if (this._refreshing) {
      this._refreshAgain = true;
      return;
    }
    this._refreshing = true;
    try {
      await this._refreshOnce();
    } finally {
      this._refreshing = false;
      if (this._refreshAgain) {
        this._refreshAgain = false;
        this._refresh();
      }
    }
  }

  private async _refreshOnce() {
    try {
      const candidates = await this._candidates();
      const latest = await this._latestIncomingByThread(candidates);
      const known = await this._knownSenders([...latest.values()]);
      const next = new Map<string, Mission>();
      for (const thread of candidates) {
        const bucket = SmartInbox.threadSmartInboxBucket(thread);
        const mission = this._toMission(thread, bucket, latest.get(thread.id), known);
        if (mission) next.set(thread.id, mission);
      }

      if (this._loaded) {
        const gone = [...this._known.values()].filter((m) => !next.has(m.thread.id));
        const done: [Mission, Resolution][] = [];
        for (const mission of gone) {
          const resolution = await this._judge(mission);
          if (resolution) done.push([mission, resolution]);
        }
        if (done.length > BULK_THRESHOLD) {
          this._awardBulk(done.length);
        } else {
          done.forEach(([mission, resolution]) => this._award(resolution, mission));
        }
      }

      this._known = next;
      this._missions = sortMissions([...next.values()]);
      this._loaded = true;
      this.trigger();
    } catch (err) {
      console.warn('[SpaceBattle] refresh failed', err);
    }
  }

  // Works out why a mission left the board. Only real work scores: a
  // thread that merely aged out of the window or the candidate limit does not.
  private async _judge(mission: Mission): Promise<Resolution | null> {
    const thread = await DatabaseStore.find<Thread>(Thread, mission.thread.id);
    let resolution: Resolution | null = null;
    if (!thread) {
      resolution = 'archive';
    } else {
      const bucket = SmartInbox.threadSmartInboxBucket(thread);
      const inboxIds = CategoryStore.getCategoriesWithRoles([thread.accountId], 'inbox').map(
        (c) => c.id
      );
      const inInbox = (thread.categories || []).some((c) => inboxIds.includes(c.id));
      if (mission.scored.kind === 'reply' && !needsReply(thread)) {
        resolution = 'reply';
      } else if (!inInbox) {
        resolution = 'archive';
      } else if (!['wanted', 'new'].includes(bucket)) {
        resolution = 'file';
      } else if (mission.scored.kind === 'file' && bucket === 'wanted') {
        resolution = 'file';
      }
    }
    return resolution;
  }

  private _awardBulk(count: number) {
    const stats = this.stats();
    const points = count * BULK_POINTS_EACH;
    AppEnv.config.set(STATS_KEY, {
      ...stats,
      xp: stats.xp + points,
      day: today(),
      dayCleared: stats.dayCleared + count,
      dayXp: stats.dayXp + points,
    });
    this._lastAward = {
      id: ++this._awardSeq,
      count,
      points,
      resolution: 'archive',
      tier: 'drone',
      combo: 0,
      subject: '',
    };
  }

  private _award(resolution: Resolution, mission: Mission) {
    const stats = this.stats();
    const now = Date.now();
    const combo = now - stats.lastCompletionAt <= COMBO_WINDOW_MS ? stats.combo + 1 : 1;
    const points = pointsFor(resolution, mission.scored.tier, combo);
    const next: BattleStats = {
      xp: stats.xp + points,
      combo,
      bestCombo: Math.max(stats.bestCombo, combo),
      lastCompletionAt: now,
      day: today(),
      dayCleared: stats.dayCleared + 1,
      dayXp: stats.dayXp + points,
    };
    AppEnv.config.set(STATS_KEY, next);
    this._lastAward = {
      id: ++this._awardSeq,
      count: 1,
      points,
      resolution,
      tier: mission.scored.tier,
      combo,
      subject: mission.thread.subject || '',
    };
  }
}

export default new BattleStore();
