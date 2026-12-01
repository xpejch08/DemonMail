import {
  scoreMission,
  tierFor,
  pointsFor,
  comboMultiplier,
  rankFor,
  sortMissions,
  isAutomatedAddress,
  isCalendarNotice,
  MissionInput,
} from '../lib/mission-score';

const base: MissionInput = {
  needsReply: false,
  automated: false,
  subject: '',
  knownSender: true,
  unfiledSender: false,
  unread: false,
  starred: false,
  participantCount: 2,
  messageCount: 1,
  snippet: '',
  hoursWaiting: 0,
};

describe('mission-score', function () {
  it('ranks a direct question waiting two days as a boss reply mission', function () {
    const m = scoreMission({
      ...base,
      needsReply: true,
      unread: true,
      snippet: 'Můžeš mi prosím poslat nabídku?',
      hoursWaiting: 50,
    });
    expect(m.kind).toEqual('reply');
    expect(m.tier).toEqual('boss');
    expect(m.reasons).toContain('Waiting 2 days');
  });

  it('keeps a direct mail from a stranger well below someone you write to', function () {
    const known = scoreMission({ ...base, needsReply: true, unread: true, hoursWaiting: 72 });
    const stranger = scoreMission({
      ...base,
      needsReply: true,
      unread: true,
      hoursWaiting: 72,
      knownSender: false,
    });
    expect(known.tier).toEqual('elite');
    expect(stranger.tier).toEqual('drone');
    expect(stranger.reasons).toContain('First-time sender');
  });

  it('scores a group thread reply below a direct one', function () {
    const direct = scoreMission({ ...base, needsReply: true });
    const group = scoreMission({ ...base, needsReply: true, participantCount: 6 });
    expect(direct.score > group.score).toBe(true);
  });

  it('makes an unfiled sender with nothing to answer a file mission', function () {
    expect(scoreMission({ ...base, unfiledSender: true }).kind).toEqual('file');
  });

  it('turns a robot that is waiting into a low file mission, not a boss', function () {
    const m = scoreMission({
      ...base,
      needsReply: true,
      automated: true,
      unread: true,
      hoursWaiting: 200,
    });
    expect(m.kind).toEqual('file');
    expect(m.tier).toEqual('drone');
  });

  it('treats calendar RSVPs as something to clear, not answer', function () {
    const m = scoreMission({
      ...base,
      needsReply: true,
      subject: 'Accepted: Weekly Updates meeting',
    });
    expect(m.kind).toEqual('read');
    expect(m.tier).toEqual('drone');
    expect(isCalendarNotice('Přijato: Porada')).toBe(true);
    expect(isCalendarNotice('Acceptance criteria for v2')).toBe(false);
  });

  it('recognises automated sender addresses', function () {
    expect(isAutomatedAddress('noreply@github.com')).toBe(true);
    expect(isAutomatedAddress('fakturace@enstra.cz')).toBe(true);
    expect(isAutomatedAddress('notifications+abc@service.com')).toBe(true);
    expect(isAutomatedAddress('jana.novakova@firma.cz')).toBe(false);
    expect(isAutomatedAddress('information.desk@x.cz')).toBe(false);
  });

  it('caps the waiting bonus', function () {
    const week = scoreMission({ ...base, needsReply: true, hoursWaiting: 24 * 7 }).score;
    const month = scoreMission({ ...base, needsReply: true, hoursWaiting: 24 * 30 }).score;
    expect(week).toEqual(month);
  });

  it('maps scores to tiers', function () {
    expect(tierFor(105)).toEqual('boss');
    expect(tierFor(70)).toEqual('elite');
    expect(tierFor(10)).toEqual('drone');
  });

  it('rewards replies most and grows with combo up to x2', function () {
    expect(pointsFor('reply', 'drone', 1)).toEqual(40);
    expect(pointsFor('reply', 'boss', 1)).toEqual(70);
    expect(pointsFor('archive', 'drone', 1)).toEqual(10);
    expect(comboMultiplier(3)).toEqual(1.4);
    expect(comboMultiplier(20)).toEqual(2);
  });

  it('computes rank and progress to the next one', function () {
    expect(rankFor(0).name).toEqual('Cadet');
    const r = rankFor(500);
    expect(r.name).toEqual('Pilot');
    expect(r.progress).toEqual(0.5);
    expect(rankFor(999999).next).toBe(null);
  });

  it('sorts by score, then by recency', function () {
    const a = { scored: scoreMission({ ...base, needsReply: true }), lastReceived: 1 };
    const b = { scored: scoreMission({ ...base, needsReply: true }), lastReceived: 2 };
    const c = { scored: scoreMission({ ...base }), lastReceived: 3 };
    expect(sortMissions([c, a, b]).map((x) => x.lastReceived)).toEqual([2, 1, 3]);
  });
});
