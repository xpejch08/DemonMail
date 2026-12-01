import React from 'react';
import { localized, Actions, AccountStore, Message, Thread } from 'mailspring-exports';
import AgentReplyStore from './agent-reply-store';
import { AgentPreset } from './agent-prompt';

interface Props {
  message: Message;
  thread: Thread;
  isMostRecent?: boolean;
}

interface State {
  running: boolean;
  composing: boolean;
  customInstruction: string;
  replyAll: boolean;
}

function isFromMe(message: Message) {
  const from = message.from && message.from[0];
  return !!from && !!AccountStore.accountForEmail(from.email);
}

/**
 * Quick-reply bar under the latest incoming message: one glowing AI chip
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
      composing: false,
      customInstruction: '',
      replyAll: false,
    };
  }

  componentDidMount() {
    this._unlisten = AgentReplyStore.listen(() =>
      this.setState({ running: AgentReplyStore.isRunning(this.props.thread?.id) })
    );
  }

  componentWillUnmount() {
    this._unlisten();
  }

  _run = (preset: AgentPreset | null) => {
    const { customInstruction, replyAll } = this.state;
    if (!preset && !customInstruction.trim()) {
      this._input?.focus();
      return;
    }
    this.setState({ composing: false, customInstruction: '' });
    AgentReplyStore.draftReply(this.props.thread, {
      preset,
      customInstruction,
      replyType: replyAll ? 'reply-all' : 'reply',
    });
  };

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
      <div className="agent-reply-bar running" role="status">
        <span className="agent-reply-spark">✦</span>
        <span className="agent-reply-shimmer">{localized('Agent is drafting your reply…')}</span>
      </div>
    );
  }

  render() {
    const { message, thread, isMostRecent } = this.props;
    if (!thread || !message || !isMostRecent || message.draft || isFromMe(message)) {
      return <span />;
    }
    if (this.state.running) {
      return this._renderRunning();
    }
    const { composing, customInstruction, replyAll } = this.state;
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
        {composing && (
          <div className="agent-reply-compose">
            <span className="agent-reply-spark">✦</span>
            <input
              ref={(el) => (this._input = el)}
              type="text"
              value={customInstruction}
              placeholder={localized('Tell the agent what to answer… (Enter)')}
              onChange={(e) => this.setState({ customInstruction: e.target.value })}
              onKeyDown={this._onKeyDown}
            />
            <button
              type="button"
              className="agent-reply-go"
              disabled={!customInstruction.trim()}
              onClick={() => this._run(null)}
            >
              {localized('Draft')}
            </button>
          </div>
        )}
      </div>
    );
  }
}
