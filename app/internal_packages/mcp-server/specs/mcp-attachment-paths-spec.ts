import { judgeAttachmentPath } from '../lib/mcp-attachment-paths';

const HOME = '/Users/jana';

describe('judgeAttachmentPath', function () {
  it('allows ordinary files in the home folder and temp folders', function () {
    expect(judgeAttachmentPath('/Users/jana/Documents/offer.pdf', HOME)).toBe(null);
    expect(judgeAttachmentPath('/Users/jana/Downloads/a b/report.xlsx', HOME)).toBe(null);
    expect(judgeAttachmentPath('/private/tmp/agent/out.pdf', HOME)).toBe(null);
  });

  it('refuses hidden folders and hidden files', function () {
    expect(judgeAttachmentPath('/Users/jana/.ssh/id_ed25519', HOME)).toContain('hidden');
    expect(judgeAttachmentPath('/Users/jana/code/app/.env', HOME)).toContain('hidden');
    expect(judgeAttachmentPath('/Users/jana/.config/gh/hosts.yml', HOME)).toContain('hidden');
  });

  it('refuses ~/Library and anything outside the allowed roots', function () {
    expect(judgeAttachmentPath('/Users/jana/Library/Keychains/login.keychain-db', HOME)).toContain(
      'Library'
    );
    expect(judgeAttachmentPath('/etc/passwd', HOME)).toContain('home folder');
    expect(judgeAttachmentPath('/Users/other/file.pdf', HOME)).toContain('home folder');
  });

  it('refuses relative paths and the root folders themselves', function () {
    expect(judgeAttachmentPath('Documents/a.pdf', HOME)).toContain('absolute');
    expect(judgeAttachmentPath('/Users/jana', HOME)).toContain('home folder');
  });
});
