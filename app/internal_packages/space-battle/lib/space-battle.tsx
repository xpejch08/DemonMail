import React from 'react';
import { localized, AccountStore } from 'mailspring-exports';
import BattleStore, { Award, BattleStats, Mission } from './battle-store';
import AgentReplyStore from '../../agent-reply/lib/agent-reply-store';
import { MissionTier, comboMultiplier, pointsFor, rankFor } from './mission-score';
import { SmartInboxBucket } from '../../../src/flux/models/smart-inbox';

const TIERS: { tier: MissionTier; title: string; blurb: string }[] = [
  { tier: 'boss', title: 'Boss fights', blurb: 'Direct asks that have waited too long' },
  { tier: 'elite', title: 'Elite squadron', blurb: 'People waiting on you' },
  { tier: 'drone', title: 'Drones', blurb: 'Quick wins: file, skim, clear' },
];

// A board you can actually clear beats an endless list.
const VISIBLE_MISSIONS = 40;

const RESOLUTION_LABEL = { reply: 'Reply sent', file: 'Sender filed', archive: 'Cleared' };

// Short label for an account tab: the part before @, or the domain for
// generic boxes (info@, stepan@ on a company domain reads better as the company).
function accountLabel(email: string) {
  const [local, domain] = email.split('@');
  if (!domain) return email;
  if (/gmail\.com$/i.test(domain)) return local;
  return domain.replace(/\.[a-z]+$/i, '');
}

interface State {
  account: string; // 'all' or an accountId
  missions: Mission[];
  loaded: boolean;
  stats: BattleStats;
  award: Award | null;
}

function waited(lastReceived: number) {
  const hours = (Date.now() - lastReceived) / 3600000;
  if (hours < 1) return localized('just now');
  if (hours < 24) return `${Math.floor(hours)} h`;
  return `${Math.floor(hours / 24)} d`;
}

class MissionCard extends React.Component<{
  mission: Mission;
  combo: number;
  accountTag: string | null;
}> {
  _renderReplyActions(drafting: boolean) {
    const { thread } = this.props.mission;
    if (drafting) {
      return <span className="battle-drafting">✦ {localized('Agent is drafting…')}</span>;
    }
    return (
      <>
        <button
          type="button"
          className="battle-btn battle-btn-ai"
          onClick={() => BattleStore.aiReply(thread, null)}
        >
          ✦ {localized('AI reply')}
        </button>
        <button type="button" className="battle-btn" onClick={() => BattleStore.reply(thread)}>
          {localized('Reply')}
        </button>
      </>
    );
  }

  // Filing missions: one click sorts the sender for good.
  _renderFileActions() {
    const { thread, scored, suggestBucket } = this.props.mission;
    const isNewHuman = scored.reasons.includes('New sender to file');
    const order: SmartInboxBucket[] =
      suggestBucket === 'newsletter'
        ? ['newsletter', 'notification']
        : ['notification', 'newsletter'];
    const label = {
      newsletter: localized('Newsletters'),
      notification: localized('Notifications'),
    };
    return (
      <>
        {order.map((bucket, i) => (
          <button
            key={bucket}
            type="button"
            className={`battle-btn ${i === 0 ? 'primary' : ''}`}
            onClick={() => BattleStore.file(thread, bucket)}
          >
            → {label[bucket]}
          </button>
        ))}
        {isNewHuman && (
          <button
            type="button"
            className="battle-btn"
            onClick={() => BattleStore.file(thread, 'wanted')}
          >
            ★ {localized('Keep as wanted')}
          </button>
        )}
      </>
    );
  }

  render() {
    const { mission, combo } = this.props;
    const { thread, scored } = mission;
    const nextCombo = combo + 1;
    const reward = pointsFor(scored.kind === 'file' ? 'file' : 'reply', scored.tier, nextCombo);
    const drafting = AgentReplyStore.isRunning(thread.id);

    return (
      <article className={`battle-card tier-${scored.tier} kind-${scored.kind}`}>
        <div className="battle-card-main" onClick={() => BattleStore.open(thread)}>
          <div className="battle-card-top">
            <span className="battle-card-sender">{mission.senderName || thread.subject}</span>
            {thread.unread && <span className="battle-card-dot" />}
            {this.props.accountTag && (
              <span className="battle-card-account">{this.props.accountTag}</span>
            )}
            <span className="battle-card-age">{waited(mission.lastReceived)}</span>
            <span className="battle-card-reward">+{reward} XP</span>
          </div>
          <div className="battle-card-subject">{thread.subject}</div>
          <div className="battle-card-snippet">{thread.snippet}</div>
          {scored.reasons.length > 0 && (
            <div className="battle-card-reasons">
              {scored.reasons.map((r) => (
                <span key={r} className="battle-chip">
                  {r}
                </span>
              ))}
            </div>
          )}
        </div>
        <div className="battle-card-actions">
          {scored.kind === 'file' ? this._renderFileActions() : this._renderReplyActions(drafting)}
          <span className="battle-sep" />
          {scored.kind !== 'file' && (
            <>
              <button
                type="button"
                className="battle-btn ghost"
                title={localized('Sender is a newsletter')}
                onClick={() => BattleStore.file(thread, 'newsletter')}
              >
                {localized('Newsletter')}
              </button>
              <button
                type="button"
                className="battle-btn ghost"
                title={localized('Sender is a notification')}
                onClick={() => BattleStore.file(thread, 'notification')}
              >
                {localized('Notification')}
              </button>
            </>
          )}
          <button
            type="button"
            className="battle-btn ghost done"
            title={localized('Done - archive it')}
            onClick={() => BattleStore.archive(thread)}
          >
            ✓ {localized('Done')}
          </button>
        </div>
      </article>
    );
  }
}

export default class SpaceBattle extends React.Component<Record<string, unknown>, State> {
  static displayName = 'SpaceBattle';
  static containerRequired = false;

  _unlisten: Array<() => void> = [];
  _toastTimer: NodeJS.Timeout | null = null;

  constructor(props) {
    super(props);
    this.state = this._fromStores();
  }

  componentDidMount() {
    this._unlisten = [BattleStore.listen(this._onChange), AgentReplyStore.listen(this._onChange)];
  }

  componentWillUnmount() {
    this._unlisten.forEach((u) => u());
    if (this._toastTimer) clearTimeout(this._toastTimer);
  }

  _fromStores(): State {
    return {
      account: this.state ? this.state.account : 'all',
      missions: BattleStore.missions(),
      loaded: BattleStore.loaded(),
      stats: BattleStore.stats(),
      award: BattleStore.lastAward(),
    };
  }

  _onChange = () => {
    const next = this._fromStores();
    if (next.award && next.award.id !== this.state.award?.id) {
      if (this._toastTimer) clearTimeout(this._toastTimer);
      this._toastTimer = setTimeout(() => this.setState({ award: null }), 3200);
    }
    this.setState(next);
  };

  _visibleMissions() {
    const { missions, account } = this.state;
    return account === 'all' ? missions : missions.filter((m) => m.accountId === account);
  }

  _renderAccountTabs() {
    const { missions, account } = this.state;
    const accounts = AccountStore.accounts();
    if (accounts.length < 2) return null;
    const tabs = [
      { id: 'all', label: localized('All mailboxes'), count: missions.length },
      ...accounts.map((a) => ({
        id: a.id,
        label: accountLabel(a.emailAddress),
        title: a.emailAddress,
        count: missions.filter((m) => m.accountId === a.id).length,
      })),
    ];
    return (
      <nav className="battle-tabs" role="tablist">
        {tabs.map((tab: any) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={account === tab.id}
            title={tab.title || tab.label}
            className={`battle-tab ${account === tab.id ? 'active' : ''}`}
            onClick={() => this.setState({ account: tab.id })}
          >
            {tab.label}
            <span className="battle-tab-count">{tab.count}</span>
          </button>
        ))}
      </nav>
    );
  }

  _renderHud() {
    const { stats } = this.state;
    const missions = this._visibleMissions();
    const rank = rankFor(stats.xp);
    const bosses = missions.filter((m) => m.scored.tier === 'boss').length;
    return (
      <header className="battle-hud">
        <div className="battle-rank">
          <div className="battle-rank-badge">{rank.level}</div>
          <div className="battle-rank-text">
            <div className="battle-rank-name">{rank.name}</div>
            <div className="battle-xp-bar">
              <div className="battle-xp-fill" style={{ width: `${rank.progress * 100}%` }} />
            </div>
            <div className="battle-xp-label">
              {stats.xp} XP
              {rank.next
                ? ` · ${rank.next.xp - stats.xp} ${localized('to')} ${rank.next.name}`
                : ''}
            </div>
          </div>
        </div>
        <div className="battle-stats">
          <div className="battle-stat">
            <div className="battle-stat-value">{missions.length}</div>
            <div className="battle-stat-label">{localized('Missions')}</div>
          </div>
          <div className="battle-stat danger">
            <div className="battle-stat-value">{bosses}</div>
            <div className="battle-stat-label">{localized('Bosses')}</div>
          </div>
          <div className="battle-stat">
            <div className="battle-stat-value">{stats.dayCleared}</div>
            <div className="battle-stat-label">{localized('Cleared today')}</div>
          </div>
          <div className={`battle-stat combo ${stats.combo > 1 ? 'active' : ''}`}>
            <div className="battle-stat-value">×{comboMultiplier(stats.combo + 1).toFixed(1)}</div>
            <div className="battle-stat-label">
              {stats.combo > 1
                ? localized('Combo %@', stats.combo)
                : localized('Best %@', stats.bestCombo)}
            </div>
          </div>
        </div>
      </header>
    );
  }

  _renderToast() {
    const { award } = this.state;
    if (!award) return null;
    return (
      <div key={award.id} className={`battle-toast tier-${award.tier}`}>
        <span className="battle-toast-points">+{award.points} XP</span>
        <span className="battle-toast-label">
          {award.count > 1
            ? localized('Bulk clear · %@ missions', award.count)
            : RESOLUTION_LABEL[award.resolution]}
          {award.tier === 'boss' ? ` · ${localized('Boss down!')}` : ''}
          {award.combo > 1 ? ` · ${localized('Combo')} ×${award.combo}` : ''}
        </span>
      </div>
    );
  }

  render() {
    const { loaded, stats, account } = this.state;
    const missions = this._visibleMissions();
    const shown = missions.slice(0, VISIBLE_MISSIONS);
    const accountTag = (m: Mission) => {
      if (account !== 'all' || AccountStore.accounts().length < 2) return null;
      const a = AccountStore.accountForId(m.accountId);
      return a ? accountLabel(a.emailAddress) : null;
    };
    const hidden = missions.length - shown.length;
    return (
      <div className="space-battle">
        {this._renderHud()}
        {this._renderAccountTabs()}
        {this._renderToast()}
        <div className="battle-board">
          {loaded && missions.length === 0 && (
            <div className="battle-empty">
              <div className="battle-empty-icon">🚀</div>
              <div className="battle-empty-title">{localized('Sector clear')}</div>
              <div className="battle-empty-text">
                {localized('Nothing is waiting on you. Enjoy the silence of space.')}
              </div>
            </div>
          )}
          {TIERS.map(({ tier, title, blurb }) => {
            const list = shown.filter((m) => m.scored.tier === tier);
            if (list.length === 0) return null;
            return (
              <section key={tier} className={`battle-section tier-${tier}`}>
                <h2>
                  <span className="battle-section-title">{localized(title)}</span>
                  <span className="battle-section-count">{list.length}</span>
                  <span className="battle-section-blurb">{localized(blurb)}</span>
                </h2>
                {list.map((m) => (
                  <MissionCard
                    key={m.thread.id}
                    mission={m}
                    combo={stats.combo}
                    accountTag={accountTag(m)}
                  />
                ))}
              </section>
            );
          })}
          {hidden > 0 && (
            <div className="battle-backlog">
              {localized('%@ more missions in the backlog — clear these first.', hidden)}
            </div>
          )}
        </div>
      </div>
    );
  }
}
