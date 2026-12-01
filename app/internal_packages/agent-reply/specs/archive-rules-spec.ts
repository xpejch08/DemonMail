import { archiveKind, archiveLine } from '../lib/archive-rules';

class ChangeLabelsTask {
  labelsToAdd: any[];
  labelsToRemove: any[];
  constructor(add: any[], remove: any[]) {
    this.labelsToAdd = add;
    this.labelsToRemove = remove;
  }
}
class ChangeFolderTask {
  folder: any;
  constructor(role: string) {
    this.folder = { role };
  }
}

describe('archive-capture', function () {
  it('recognises archive and undo on Gmail labels', function () {
    expect(archiveKind(new ChangeLabelsTask([], [{ role: 'inbox' }]))).toEqual('archive');
    expect(archiveKind(new ChangeLabelsTask([{ role: 'inbox' }], []))).toEqual('unarchive');
    expect(archiveKind(new ChangeLabelsTask([{ role: null }], []))).toBe(null);
  });

  it('recognises archive folders and ignores trash', function () {
    expect(archiveKind(new ChangeFolderTask('archive'))).toEqual('archive');
    expect(archiveKind(new ChangeFolderTask('inbox'))).toEqual('unarchive');
    expect(archiveKind(new ChangeFolderTask('trash'))).toBe(null);
    expect(archiveKind({})).toBe(null);
  });

  it('formats the line with the Message-ID and marks restores', function () {
    const entry = {
      sender: 'Jana',
      subject: 'Nabídka',
      snippet: 'Ahoj',
      account: 'a@b.cz',
      id: 'X@y',
    };
    expect(archiveLine(entry)).toEqual('- **Jana** — „Nabídka“ · Ahoj · `a@b.cz` · `X@y`');
    expect(archiveLine(entry, true)).toContain('vráceno do inboxu');
  });
});
