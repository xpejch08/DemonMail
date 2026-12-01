import { DEFAULT_PRESETS, buildUserPrompt, htmlToText } from '../lib/agent-prompt';

const message = (text: string, minutes = 0) => ({
  from: 'Jana <jana@example.com>',
  to: 'stepan@example.com',
  date: new Date(Date.UTC(2026, 10, 30, 10, minutes)),
  text,
});

describe('agent-prompt', function () {
  describe('htmlToText', function () {
    it('turns block tags into line breaks and drops markup', function () {
      expect(htmlToText('<p>Ahoj</p><div>jak se <b>máš</b>?<br>Jana</div>')).toEqual(
        'Ahoj\n\njak se máš?\nJana'
      );
    });

    it('removes style and script content and decodes entities', function () {
      expect(htmlToText('<style>p{color:red}</style><p>A&nbsp;&amp;&nbsp;B &lt;3</p>')).toEqual(
        'A & B <3'
      );
    });
  });

  describe('buildUserPrompt', function () {
    const base = {
      threadId: 't:123',
      messageId: 'm:456',
      subject: 'Schůzka',
      replyType: 'reply' as const,
      preset: null,
      customInstruction: '',
      messages: [message('Ahoj, hodí se ti čtvrtek?')],
    };

    it('carries the thread id and reply type the tool call needs', function () {
      const prompt = buildUserPrompt({ ...base, replyType: 'reply-all' });
      expect(prompt).toContain('threadId: t:123');
      expect(prompt).toContain('messageId: m:456');
      expect(prompt).toContain('type: reply-all');
      expect(prompt).toContain('Ahoj, hodí se ti čtvrtek?');
    });

    it('combines the preset with the custom instruction', function () {
      const prompt = buildUserPrompt({
        ...base,
        preset: DEFAULT_PRESETS[1],
        customInstruction: '  navrhni pátek  ',
      });
      expect(prompt).toContain(`- ${DEFAULT_PRESETS[1].instruction}`);
      expect(prompt).toContain('- navrhni pátek');
    });

    it('falls back to a generic instruction when none is given', function () {
      expect(buildUserPrompt(base)).toContain(
        '- Reply appropriately to the message identified by messageId.'
      );
    });

    it('keeps only the most recent messages and truncates long ones', function () {
      const messages = Array.from({ length: 8 }, (_, i) => message(`zpráva ${i}`, i));
      messages[7] = message('x'.repeat(7000), 7);
      const prompt = buildUserPrompt({ ...base, messages });
      expect(prompt).not.toContain('zpráva 1\n');
      expect(prompt).toContain('zpráva 2');
      expect(prompt).toContain('[…truncated]');
    });
  });
});
