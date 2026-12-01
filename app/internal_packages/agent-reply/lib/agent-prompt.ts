export interface AgentPreset {
  id: string;
  label: string;
  instruction: string;
}

export interface ContextMessage {
  from: string;
  to: string;
  date: Date;
  text: string;
}

export interface ReplyRequest {
  threadId: string;
  messageId: string;
  subject: string;
  replyType: 'reply' | 'reply-all';
  preset: AgentPreset | null;
  customInstruction: string;
  messages: ContextMessage[];
}

export const DEFAULT_PRESETS: AgentPreset[] = [
  {
    id: 'work',
    label: 'Work',
    instruction:
      'Professional, concise and friendly. Get to the point, answer every question asked, ' +
      'propose a concrete next step. In Czech, mirror whether the other side uses vykání or tykání.',
  },
  {
    id: 'friend',
    label: 'Friend',
    instruction:
      'Casual and warm, like writing to a friend. Short sentences, tykání in Czech, no corporate phrasing.',
  },
];

const MAX_CHARS_PER_MESSAGE = 6000;
const MAX_MESSAGES = 6;

const BLOCK_TAGS = /<\/?(p|div|br|tr|li|h[1-6]|blockquote|table)[^>]*>/gi;
const ENTITIES: Record<string, string> = {
  '&nbsp;': ' ',
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
};

export function htmlToText(html: string): string {
  return html
    .replace(/<(style|script|head)[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(BLOCK_TAGS, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&(nbsp|amp|lt|gt|quot|#39);/g, (entity) => ENTITIES[entity])
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n\s*\n+/g, '\n\n')
    .trim();
}

function truncate(text: string, max: number) {
  return text.length <= max ? text : `${text.slice(0, max)}\n[…truncated]`;
}

function formatMessage(message: ContextMessage) {
  return [
    `From: ${message.from}`,
    `To: ${message.to}`,
    `Date: ${message.date.toISOString()}`,
    '',
    truncate(message.text, MAX_CHARS_PER_MESSAGE),
  ].join('\n');
}

// How to use the user's Obsidian vault as read-only background. The vault's
// own CLAUDE.md is deliberately not loaded (the run's working directory is a
// temp folder): its approval rules are written for interactive sessions.
export function vaultContextPrompt(vault: string | null): string[] {
  if (!vault) return [];
  return [
    '',
    `Background knowledge: the user's Obsidian vault is at ${vault} (read-only for you).`,
    'Before writing, look the sender and their company up there with Grep/Glob/Read:',
    '- People/_index.md (alias table) and People/<name>.md',
    '- Work/Clients.md and the Area hub notes (their "Current state" sections)',
    '- recent Daily/YYYY-MM-DD.md notes that mention them',
    'Use at most 6 lookups and only what is relevant: who they are, what was agreed,',
    'what is open. Never mention the vault or your notes in the email itself.',
  ];
}

export function buildSystemPrompt(vault: string | null = null): string {
  return [
    'You draft email replies inside DemonMail, the user’s mail client.',
    'Produce exactly one reply draft by calling the mcp__demonmail__reply_to_thread tool once,',
    'with the threadId, messageId and type given in the request and the reply as simple HTML',
    '(<p>, <br>, <ul>). Never use create_draft: the reply must be threaded under that message.',
    'Never send anything. Do not include a subject line, a greeting header block, the quoted',
    'original or a signature — DemonMail adds the signature and the quote itself.',
    'Reply in the language of the latest incoming message unless the instructions say otherwise.',
    'Write as the user (first person). If information you would need is missing, leave a clearly',
    'marked placeholder like [DOPLNIT: …] rather than inventing facts.',
    'When the tool call succeeds, answer with one short line describing the draft.',
    ...vaultContextPrompt(vault),
  ].join('\n');
}

export function buildOverviewSystemPrompt(vault: string | null = null): string {
  return [
    'You brief the user on an email conversation in their mail client.',
    'Answer in Czech in AT MOST 3 short sentences, about 50 words in total. Plain text only:',
    'no headings, bullets, greeting, advice or recommendations, no "doporučuju".',
    'Say who the sender is, what they want or offer, and what the user must do and by when',
    '(or that nothing is needed). Name concrete things: products, prices, dates.',
    'Add one short clause from the vault only if it changes the picture (an existing',
    'client, an open task, a past deal).',
    ...vaultContextPrompt(vault),
  ].join('\n');
}

export function buildOverviewPrompt(subject: string, messages: ContextMessage[]): string {
  const recent = messages.slice(-MAX_MESSAGES);
  return [
    `Subject: ${subject}`,
    '',
    `Conversation (oldest first, last ${recent.length} messages, quoted history removed):`,
    ...recent.map((message) => `\n----- message -----\n${formatMessage(message)}`),
  ].join('\n');
}

export function buildUserPrompt(request: ReplyRequest): string {
  const instructions = [request.preset?.instruction, request.customInstruction.trim()]
    .filter(Boolean)
    .map((line) => `- ${line}`);
  const recent = request.messages.slice(-MAX_MESSAGES);

  return [
    `threadId: ${request.threadId}`,
    `messageId: ${request.messageId}`,
    `type: ${request.replyType}`,
    `Subject: ${request.subject}`,
    '',
    'Style and instructions:',
    ...(instructions.length
      ? instructions
      : ['- Reply appropriately to the message identified by messageId.']),
    '',
    `Conversation (oldest first, last ${recent.length} messages, quoted history removed):`,
    ...recent.map((message) => `\n----- message -----\n${formatMessage(message)}`),
  ].join('\n');
}
