import MailspringStore from 'mailspring-store';
import { DatabaseStore, Message, QuotedHTMLTransformer, Thread } from 'mailspring-exports';
import { checkAccessLevel, isAccountAllowed } from '../../mcp-server/lib/mcp-access-control';
import {
  AgentPreset,
  ContextMessage,
  DEFAULT_PRESETS,
  buildSystemPrompt,
  buildUserPrompt,
  htmlToText,
} from './agent-prompt';
import { findClaudeBinary, runClaude } from './claude-cli';

export interface AgentReplyOptions {
  messageId: string;
  preset: AgentPreset | null;
  customInstruction: string;
  replyType: 'reply' | 'reply-all';
}

function formatContacts(contacts: { name?: string; email: string }[] = []) {
  return contacts.map((c) => (c.name ? `${c.name} <${c.email}>` : c.email)).join(', ');
}

function mcpProblem(thread: Thread): string | null {
  if (!AppEnv.config.get('core.mcp.enabled')) {
    return 'The MCP server is off. Turn it on in Preferences → MCP Server.';
  }
  const accessError = checkAccessLevel('write');
  if (accessError) return `${accessError} Change it in Preferences → MCP Server.`;
  if (!isAccountAllowed(thread.accountId)) {
    return 'This account is not enabled for MCP. Enable it in Preferences → MCP Server.';
  }
  return null;
}

class AgentReplyStore extends MailspringStore {
  private _running = new Set<string>();

  presets(): AgentPreset[] {
    const stored = AppEnv.config.get('core.agentReply.presets');
    return Array.isArray(stored) && stored.length ? stored : DEFAULT_PRESETS;
  }

  isRunning(threadId: string) {
    return this._running.has(threadId);
  }

  async draftReply(thread: Thread, options: AgentReplyOptions) {
    if (this._running.has(thread.id)) return;

    const problem = mcpProblem(thread);
    if (problem) {
      AppEnv.showErrorDialog({ title: 'Agent reply', message: problem });
      return;
    }
    const binary = await findClaudeBinary(AppEnv.config.get('core.agentReply.claudePath') || '');
    if (!binary) {
      AppEnv.showErrorDialog({
        title: 'Agent reply',
        message:
          'Claude Code CLI not found. Install it, or set its path in Preferences → Agent Reply.',
      });
      return;
    }

    this._running.add(thread.id);
    this.trigger();
    // Draft dates are stored with second precision, so leave some slack.
    const startedAt = new Date(Date.now() - 5000);
    try {
      const result = await runClaude({
        binary,
        model: AppEnv.config.get('core.agentReply.model') || '',
        mcpUrl: `http://127.0.0.1:${AppEnv.config.get('core.mcp.port') || 2587}/mcp`,
        mcpToken: AppEnv.config.get('core.mcp.token'),
        systemPrompt: buildSystemPrompt(),
        userPrompt: buildUserPrompt({
          threadId: thread.id,
          messageId: options.messageId,
          subject: thread.subject || '',
          replyType: options.replyType,
          preset: options.preset,
          customInstruction: options.customInstruction,
          messages: await this._contextMessages(thread),
        }),
      });
      // A zero exit code is not proof of work: only a new draft in the
      // thread shows that the agent actually called reply_to_thread.
      if (!(await this._hasDraftSince(thread, startedAt))) {
        AppEnv.showErrorDialog({
          title: 'Agent reply',
          message: `No draft was created.\n\n${result.summary}`,
        });
      }
    } finally {
      this._running.delete(thread.id);
      this.trigger();
    }
  }

  private async _contextMessages(thread: Thread): Promise<ContextMessage[]> {
    const messages = await DatabaseStore.findAll<Message>(Message, { threadId: thread.id })
      .include(Message.attributes.body)
      .order(Message.attributes.date.ascending());
    return messages
      .filter((m) => !m.draft && !m.isHidden())
      .map((m) => ({
        from: formatContacts(m.from),
        to: formatContacts([...(m.to || []), ...(m.cc || [])]),
        date: m.date,
        text: htmlToText(QuotedHTMLTransformer.removeQuotedHTML(m.body || '')),
      }));
  }

  private async _hasDraftSince(thread: Thread, since: Date) {
    const drafts = await DatabaseStore.findAll<Message>(Message, {
      threadId: thread.id,
      draft: true,
    });
    return drafts.some((d) => d.date >= since);
  }
}

export default new AgentReplyStore();
