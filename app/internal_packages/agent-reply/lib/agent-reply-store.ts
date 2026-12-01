import MailspringStore from 'mailspring-store';
import {
  AccountStore,
  DatabaseStore,
  Message,
  QuotedHTMLTransformer,
  Thread,
} from 'mailspring-exports';
import { checkAccessLevel, isAccountAllowed } from '../../mcp-server/lib/mcp-access-control';
import {
  AgentPreset,
  ContextMessage,
  DEFAULT_PRESETS,
  buildOverviewPrompt,
  buildOverviewSystemPrompt,
  buildSystemPrompt,
  buildUserPrompt,
  htmlToText,
} from './agent-prompt';
import { REPLY_MCP_TOOLS, findClaudeBinary, runClaude } from './claude-cli';
import { DRAFTS_HEADING, OVERVIEW_HEADING, findVault, oneLine, writeToDaily } from './vault';

export interface AgentReplyOptions {
  messageId: string;
  preset: AgentPreset | null;
  customInstruction: string;
  replyType: 'reply' | 'reply-all';
}

export interface Overview {
  status: 'loading' | 'done' | 'error';
  text: string;
  savedTo: string | null;
}

function formatContacts(contacts: { name?: string; email: string }[] = []) {
  return contacts.map((c) => (c.name ? `${c.name} <${c.email}>` : c.email)).join(', ');
}

function senderLabel(message: Message | null) {
  const from = message && message.from && message.from[0];
  return from ? from.name || from.email : 'neznámý odesílatel';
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
  private _overviews = new Map<string, Overview>();

  presets(): AgentPreset[] {
    const stored = AppEnv.config.get('core.agentReply.presets');
    return Array.isArray(stored) && stored.length ? stored : DEFAULT_PRESETS;
  }

  isRunning(threadId: string) {
    return this._running.has(threadId);
  }

  overviewFor(messageId: string): Overview | null {
    return this._overviews.get(messageId) || null;
  }

  vault(): string | null {
    return findVault(AppEnv.config.get('core.agentReply.vaultPath') || '');
  }

  private async _binary() {
    const binary = await findClaudeBinary(AppEnv.config.get('core.agentReply.claudePath') || '');
    if (!binary) {
      AppEnv.showErrorDialog({
        title: 'Agent reply',
        message:
          'Claude Code CLI not found. Install it, or set its path in Preferences → Agent Reply.',
      });
    }
    return binary;
  }

  async draftReply(thread: Thread, options: AgentReplyOptions) {
    if (this._running.has(thread.id)) return;

    const problem = mcpProblem(thread);
    if (problem) {
      AppEnv.showErrorDialog({ title: 'Agent reply', message: problem });
      return;
    }
    const binary = await this._binary();
    if (!binary) return;

    this._running.add(thread.id);
    this.trigger();
    // Draft dates are stored with second precision, so leave some slack.
    const startedAt = new Date(Date.now() - 5000);
    const vault = this.vault();
    try {
      const result = await runClaude({
        binary,
        model: AppEnv.config.get('core.agentReply.model') || '',
        mcp: {
          url: `http://127.0.0.1:${AppEnv.config.get('core.mcp.port') || 2587}/mcp`,
          token: AppEnv.config.get('core.mcp.token'),
          tools: REPLY_MCP_TOOLS,
        },
        readDirs: vault ? [vault] : [],
        systemPrompt: buildSystemPrompt(vault),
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
      const draft = await this._draftSince(thread, startedAt);
      if (!draft) {
        AppEnv.showErrorDialog({
          title: 'Agent reply',
          message: `No draft was created.\n\n${result.summary}`,
        });
        return;
      }
      if (vault) this._logDraft(vault, thread, draft, options);
    } finally {
      this._running.delete(thread.id);
      this.trigger();
    }
  }

  async overview(thread: Thread, message: Message) {
    const current = this._overviews.get(message.id);
    if (current && current.status === 'loading') return;
    const binary = await this._binary();
    if (!binary) return;

    this._overviews.set(message.id, { status: 'loading', text: '', savedTo: null });
    this.trigger();
    const vault = this.vault();
    try {
      const result = await runClaude({
        binary,
        model: AppEnv.config.get('core.agentReply.model') || '',
        readDirs: vault ? [vault] : [],
        systemPrompt: buildOverviewSystemPrompt(vault),
        userPrompt: buildOverviewPrompt(thread.subject || '', await this._contextMessages(thread)),
      });
      if (!result.ok || !result.summary) {
        this._overviews.set(message.id, {
          status: 'error',
          text: result.summary || 'No overview came back.',
          savedTo: null,
        });
        return;
      }
      const savedTo = vault ? this._logOverview(vault, thread, message, result.summary) : null;
      this._overviews.set(message.id, { status: 'done', text: result.summary, savedTo });
    } catch (err) {
      this._overviews.set(message.id, { status: 'error', text: String(err), savedTo: null });
    } finally {
      this.trigger();
    }
  }

  // ── Vault capture (Daily/<today>.md, keyed by RFC Message-ID) ──

  private _logDraft(vault: string, thread: Thread, draft: Message, options: AgentReplyOptions) {
    try {
      const account = AccountStore.accountForId(draft.accountId);
      const to = (draft.to || []).map((c) => c.name || c.email).join(', ');
      const style = options.preset ? options.preset.label : 'vlastní instrukce';
      const excerpt = oneLine(htmlToText(QuotedHTMLTransformer.removeQuotedHTML(draft.body || '')));
      const line =
        `- [ ] **${to || 'odpověď'} — ${thread.subject || '(bez předmětu)'}** — AI draft (${style})` +
        ` na účtu \`${account ? account.emailAddress : draft.accountId}\`,` +
        ` \`${draft.headerMessageId}\`. Neodesláno. „${excerpt}“`;
      writeToDaily(vault, DRAFTS_HEADING, draft.headerMessageId, line);
    } catch (err) {
      console.warn('[AgentReply] could not write the draft to the vault', err);
    }
  }

  private _logOverview(vault: string, thread: Thread, message: Message, summary: string) {
    try {
      const line =
        `- **${senderLabel(message)}** — „${thread.subject || '(bez předmětu)'}“:` +
        ` ${oneLine(summary, 600)} \`${message.headerMessageId}\``;
      return writeToDaily(vault, OVERVIEW_HEADING, message.headerMessageId, line);
    } catch (err) {
      console.warn('[AgentReply] could not write the overview to the vault', err);
      return null;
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

  private async _draftSince(thread: Thread, since: Date): Promise<Message | null> {
    const drafts = await DatabaseStore.findAll<Message>(Message, {
      threadId: thread.id,
      draft: true,
    }).include(Message.attributes.body);
    const fresh = drafts.filter((d) => d.date >= since).sort((a, b) => +b.date - +a.date);
    return fresh[0] || null;
  }
}

export default new AgentReplyStore();
