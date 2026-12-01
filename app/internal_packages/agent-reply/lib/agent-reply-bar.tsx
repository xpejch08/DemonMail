import React from 'react';
import { localized, Actions, Message, Thread } from 'mailspring-exports';
import AgentReplyStore, { Overview } from './agent-reply-store';
import { AgentPreset } from './agent-prompt';

interface Props {
  message: Message;
  thread: Thread;
}

interface State {
  running: boolean;
  overview: Overview | null;
  overviewOpen: boolean;
  composing: boolean;
  customInstruction: string;
  replyAll: boolean;
}

/**
 * Quick-reply bar under each open message: one glowing AI chip
 * that opens an inline instruction field, the presets as one-click chips,
 * and plain reply / forward. Lives where the eye already is when deciding
 * how to answer, instead of up in the toolbar.
 */
export class AgentReplyBar extends React.Component<Props, State> {
  static displayName = 'AgentReplyBar';
  static containerRequired = false;

  _unlisten: () => void;
  _input: HTMLInputElement | null = null;

  constructor(props: Props) {
    super(props);
    this.state = {
      running: AgentReplyStore.isRunning(props.thread?.id),
      overview: props.message ? AgentReplyStore.overviewFor(props.message.id) : null,
      overviewOpen: !!(props.message && AgentReplyStore.overviewFor(props.message.id)),
      composing: false,
      customInstruction: '',
      replyAll: false,
    };
  }

  componentDidMount() {
    this._unlisten = AgentReplyStore.listen(() =>
      this.setState({
        running: AgentReplyStore.isRunning(this.props.thread?.id),
        overview: this.props.message ? AgentReplyStore.overviewFor(this.props.message.id) : null,
      })
    );
  }

  componentWillUnmount() {
    this._unlisten();
  }

  _run = (preset: AgentPreset | null) => {
    const { customInstruction, replyAll } = this.state;
    this.setState({ composing: false, customInstruction: '' });
    AgentReplyStore.draftReply(this.props.thread, {
      messageId: this.props.message.id,
      preset,
      customInstruction,
      replyType: replyAll ? 'reply-all' : 'reply',
    });
  };

  _onOverview = () => {
    const { overview, overviewOpen } = this.state;
    if (overview && overview.status !== 'error' && overviewOpen) {
      this.setState({ overviewOpen: false });
      return;
    }
    this.setState({ overviewOpen: true });
    if (!overview || overview.status === 'error') {
      AgentReplyStore.overview(this.props.thread, this.props.message);
    }
  };

  _renderOverview() {
    const { overview, overviewOpen } = this.state;
    if (!overviewOpen || !overview) return null;
    if (overview.status === 'loading') {
      return (
        <div className="agent-overview loading">
          <span className="agent-reply-spark">≡</span>
          <span className="agent-reply-shimmer">{localized('Reading the thread…')}</span>
        </div>
      );
    }
    return (
      <div className={`agent-overview ${overview.status}`}>
        <div className="agent-overview-text">{overview.text}</div>
        <div className="agent-overview-meta">
          {overview.status === 'done' &&
            (overview.savedTo
              ? `✓ ${localized('Saved to Obsidian (today’s daily note)')}`
              : localized('Obsidian vault not found — set it in Preferences → Agent Reply'))}
          {overview.status === 'error' && (
            <button type="button" className="agent-overview-retry" onClick={this._onOverview}>
              {localized('Try again')}
            </button>
          )}
        </div>
      </div>
    );
  }

  _onAiChip = () => {
    this.setState({ composing: !this.state.composing }, () => this._input?.focus());
  };

  _onKeyDown = (event: React.KeyboardEvent) => {
    event.stopPropagation();
    if (event.key === 'Enter') {
      event.preventDefault();
      this._run(null);
    } else if (event.key === 'Escape') {
      this.setState({ composing: false });
    }
  };

  _reply = (type: 'reply' | 'reply-all') => {
    const { thread, message } = this.props;
    Actions.composeReply({ thread, message, type, behavior: 'prefer-existing-if-pristine' });
  };

  _forward = () => {
    const { thread, message } = this.props;
    Actions.composeForward({ thread, message });
  };

  _renderRunning() {
    return (
      <div className="agent-reply-running" role="status">
        <span className="agent-reply-spark">✦</span>
        <span className="agent-reply-shimmer">{localized('Agent is drafting your reply…')}</span>
      </div>
    );
  }

  render() {
    const { message, thread } = this.props;
    // Every open message gets the bar, the user's own included (a follow-up
    // is a reply too). The draft answers the message the bar sits under.
    if (!thread || !message || message.draft) {
      return <span />;
    }
    if (this.state.running) {
      return (
        <div className="agent-reply-bar" onClick={(e) => e.stopPropagation()}>
          {this._renderRunning()}
          {this._renderOverview()}
        </div>
      );
    }
    const { composing, customInstruction, replyAll, overview, overviewOpen } = this.state;
    const manyRecipients = (message.to?.length || 0) + (message.cc?.length || 0) > 1;

    return (
      <div className="agent-reply-bar" onClick={(e) => e.stopPropagation()}>
        <div className="agent-reply-row">
          <button
            type="button"
            className={`agent-reply-ai ${composing ? 'active' : ''}`}
            title={localized('Draft a reply with AI')}
            onClick={this._onAiChip}
          >
            <span className="agent-reply-spark">✦</span>
            {localized('AI reply')}
          </button>
          {AgentReplyStore.presets().map((preset) => (
            <button
              key={preset.id}
              type="button"
              className="agent-reply-chip"
              title={preset.instruction}
              onClick={() => this._run(preset)}
            >
              {preset.label}
            </button>
          ))}
          {manyRecipients && (
            <button
              type="button"
              className={`agent-reply-chip toggle ${replyAll ? 'on' : ''}`}
              title={localized('Draft as reply-all')}
              onClick={() => this.setState({ replyAll: !replyAll })}
            >
              {localized('All')}
            </button>
          )}
          <button
            type="button"
            className={`agent-reply-chip overview ${overviewOpen && overview ? 'on' : ''}`}
            title={localized('2-3 sentence brief of this thread, also saved to Obsidian')}
            onClick={this._onOverview}
          >
            ≡ {localized('Overview')}
          </button>
          <div className="agent-reply-spacer" />
          <button
            type="button"
            className="agent-reply-icon"
            title={localized('Reply')}
            onClick={() => this._reply('reply')}
          >
            ↩
          </button>
          <button
            type="button"
            className="agent-reply-icon"
            title={localized('Forward')}
            onClick={this._forward}
          >
            ↪
          </button>
        </div>
        {this._renderOverview()}
        {composing && (
          <div className="agent-reply-compose">
            <span className="agent-reply-spark">✦</span>
            <input
              ref={(el) => (this._input = el)}
              type="text"
              value={customInstruction}
              placeholder={localized('Optional: what should the reply say? Enter to draft')}
              onChange={(e) => this.setState({ customInstruction: e.target.value })}
              onKeyDown={this._onKeyDown}
            />
            <button type="button" className="agent-reply-go" onClick={() => this._run(null)}>
              {localized('Draft')}
            </button>
          </div>
        )}
      </div>
    );
  }
}
