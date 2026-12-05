// Sync engine checks with simulated devices sharing one folder (offline).
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Db } from '../src/main/db';
import { DesktopSync, type ItemAdapter } from '../src/main/sync/desktopSync';
import { COMPACT_AFTER } from '../src/sync/engine';
import { FolderTransport } from '../src/main/sync/folder';

const tick = () => new Promise(r => setTimeout(r, 5)); // distinct clock ms

function device(dir: string, name: string) {
  const db = new Db(join(dir, `${name}.db`));
  const sync = new DesktopSync(db, name);
  return { db, sync };
}

/** Adds a novel with n chapters to the library. */
function addNovel(db: Db, path: string, n: number) {
  const id = db.upsertNovel({
    pluginId: 'src',
    path,
    name: `Novel ${path}`,
    inLibrary: true,
  });
  db.setInLibrary(id, true);
  db.mergeChapters(
    id,
    Array.from({ length: n }, (_, i) => ({
      path: `${path}/${i + 1}`,
      name: `Chapter ${i + 1}`,
    })),
  );
  return id;
}

const chapterState = (db: Db, novelPath: string) => {
  const novel = db.findNovel('src', novelPath);
  if (!novel) return null;
  return db
    .getChapters(novel.id)
    .map(
      c => `${c.unread ? 'U' : 'R'}${c.progress ?? 0}${c.bookmark ? 'B' : ''}`,
    )
    .join(' ');
};

async function main() {
  const dir = mkdtempSync(join(tmpdir(), 'lnr-sync-'));
  const folder = new FolderTransport(join(dir, 'shared'));
  const step = (s: string) => console.log(`\n▶ ${s}`);
  try {
    const A = device(dir, 'A');
    const B = device(dir, 'B');

    step('A has a library with history; B is empty. Both enable sync.');
    const n1 = addNovel(A.db, '/n1', 4);
    const chA = A.db.getChapters(n1);
    A.db.markChapters([chA[0].id, chA[1].id], true);
    A.db.saveProgress(chA[2].id, 40);
    const cat = A.db.ensureCategory('Reading');
    A.db.setNovelCategories(n1, [cat]);
    await A.sync.enable();
    await B.sync.enable();
    console.log(
      '  A pushed',
      (await A.sync.sync(folder)).pushedRecords,
      'records',
    );
    const rb = await B.sync.sync(folder);
    console.log(
      '  B applied',
      rb.appliedFields,
      'fields from',
      rb.pulledFiles,
      'file(s)',
    );
    assert.equal(
      chapterState(B.db, '/n1'),
      'R100 R100 U40',
      "B should have A's read state",
    );
    const libB = B.db.getLibrary();
    assert.equal(libB.length, 1);
    assert.deepEqual(B.db.getNovelCategoryNames(libB[0].id), ['Reading']);
    console.log(
      '  ok: B now has',
      libB[0].name,
      '→',
      chapterState(B.db, '/n1'),
      'in category Reading',
    );

    step('B reads on; A picks it up.');
    await tick();
    const nB = B.db.findNovel('src', '/n1')!;
    const chB = B.db.getChapters(nB.id);
    B.db.saveProgress(chB[2].id, 100);
    await B.sync.recordChapters(
      [chB[2].id],
      ['unread', 'progress', 'readTime'],
    );
    B.db.toggleBookmark(chB[1].id);
    await B.sync.recordChapters([chB[1].id], ['bookmark']);
    await B.sync.sync(folder);
    await A.sync.sync(folder);
    // A has 4 chapters (B only knew 3 with state + its own copy); compare first 3.
    assert.equal(
      chapterState(A.db, '/n1')!.split(' ').slice(0, 3).join(' '),
      'R100 R100B R100',
    );
    console.log('  ok: A →', chapterState(A.db, '/n1'));

    step('Same field changed on both: the later change wins everywhere.');
    await tick();
    A.db.markChapters([chA[3].id], true); // A: read
    await A.sync.recordChapters([chA[3].id], ['unread', 'progress']);
    await tick();
    const ch4B = B.db.findOrCreateChapter(nB.id, '/n1/4', 'Chapter 4');
    B.db.setChapterFields(ch4B.id, { progress: 25 }); // B: later, partial progress
    await B.sync.recordChapters([ch4B.id], ['progress']);
    await A.sync.sync(folder);
    await B.sync.sync(folder);
    await A.sync.sync(folder);
    const a4 = A.db.getChapter(chA[3].id)!;
    const b4 = B.db.getChapter(ch4B.id)!;
    assert.equal(a4.progress, 25);
    assert.equal(b4.progress, 25);
    assert.equal(a4.unread, false);
    assert.equal(b4.unread, false);
    console.log(
      '  ok: both have chapter 4 = read, progress 25 (unread from A, progress from B, newest each)',
    );

    step(
      'Device C joins with an OLD copy of the library (stale states must not win).',
    );
    const C = device(dir, 'C');
    const n1c = addNovel(C.db, '/n1', 4); // all unread, never opened
    const chC = C.db.getChapters(n1c);
    // C read chapter 1 long ago:
    C.db.setChapterFields(chC[0].id, {
      unread: false,
      progress: 100,
      readTime: '2020-01-01T00:00:00.000Z',
    });
    await C.sync.enable();
    await C.sync.sync(folder);
    await A.sync.sync(folder);
    assert.equal(chapterState(C.db, '/n1'), chapterState(A.db, '/n1'));
    console.log(
      '  ok: C caught up →',
      chapterState(C.db, '/n1'),
      '; A unchanged →',
      chapterState(A.db, '/n1'),
    );

    step('Removing from library and changing categories sync too.');
    await tick();
    A.db.setNovelCategories(n1, [A.db.ensureCategory('Finished')]);
    await A.sync.recordNovel(n1, ['categories']);
    await A.sync.sync(folder);
    await B.sync.sync(folder);
    assert.deepEqual(B.db.getNovelCategoryNames(nB.id), ['Finished']);
    await tick();
    B.db.setInLibrary(nB.id, false);
    await B.sync.recordNovel(nB.id, ['inLibrary']);
    await B.sync.sync(folder);
    await A.sync.sync(folder);
    assert.equal(A.db.getLibrary().length, 0);
    console.log(
      '  ok: category rename and library removal reached the other device',
    );

    step('Nothing to send → no new file.');
    const before = readdirSync(join(dir, 'shared')).length;
    await A.sync.sync(folder);
    await A.sync.sync(folder);
    assert.equal(readdirSync(join(dir, 'shared')).length, before);
    console.log(`  ok: ${before} batch files total`);

    step('Extensions and repositories follow the user.');
    const folder2 = new FolderTransport(join(dir, 'shared2'));
    const fakeApp = () => {
      const state = {
        plugin: {} as Record<string, Record<string, unknown>>,
        repo: {} as Record<string, Record<string, unknown>>,
      };
      const adapter: ItemAdapter = {
        list: async kind => ({ ...state[kind] }),
        apply: async (rec, present) => {
          if (present) state[rec.kind][rec.id] = rec.m;
          else delete state[rec.kind][rec.id];
        },
      };
      return { state, adapter };
    };
    const appD = fakeApp();
    const appE = fakeApp();
    appD.state.plugin.novelbin = {
      id: 'novelbin',
      name: 'Novel Bin',
      url: 'https://x/novelbin.js',
      version: '1.0',
    };
    appD.state.repo['https://repo/plugins.min.json'] = {};
    const D = { db: new Db(join(dir, 'D.db')) };
    const E = { db: new Db(join(dir, 'E.db')) };
    const syncD = new DesktopSync(D.db, 'D', appD.adapter);
    const syncE = new DesktopSync(E.db, 'E', appE.adapter);
    await syncD.enable();
    await syncE.enable();
    await syncD.sync(folder2);
    await syncE.sync(folder2);
    assert.deepEqual(Object.keys(appE.state.plugin), ['novelbin']);
    assert.equal(appE.state.plugin.novelbin.url, 'https://x/novelbin.js');
    assert.deepEqual(Object.keys(appE.state.repo), [
      'https://repo/plugins.min.json',
    ]);
    console.log('  ok: E got the extension and repository installed on D');
    await tick();
    delete appE.state.plugin.novelbin; // uninstalled on E
    await syncE.sync(folder2);
    await syncD.sync(folder2);
    assert.deepEqual(Object.keys(appD.state.plugin), []);
    // D applying the removal must not echo it back as a new local change.
    assert.equal(syncD.status().pending, 0);
    await syncD.sync(folder2);
    assert.equal((await syncD.sync(folder2)).pushedRecords, 0);
    console.log('  ok: uninstalling on E removed it on D, with no echo');

    step('Quick sync skips the work when nothing changed.');
    const quickD = await syncD.sync(folder2, true); // first quick check always syncs
    assert.ok(!quickD.skipped);
    const quickD2 = await syncD.sync(folder2, true);
    assert.ok(quickD2.skipped, 'second quick check should skip');
    await tick();
    appE.state.repo['https://other/plugins.min.json'] = {};
    await syncE.sync(folder2);
    const quickD3 = await syncD.sync(folder2, true);
    assert.ok(
      !quickD3.skipped && quickD3.appliedFields > 0,
      'new file from E should trigger a sync',
    );
    assert.ok('https://other/plugins.min.json' in appD.state.repo);
    console.log('  ok: skipped when idle, synced when E added a file');

    step(
      `Compaction: after ${COMPACT_AFTER} files a device folds them into one snapshot.`,
    );
    const nD = addNovel(D.db, '/long', 3);
    const chD = D.db.getChapters(nD);
    for (let i = 0; i < COMPACT_AFTER + 2; i++) {
      await tick();
      D.db.saveProgress(chD[i % 3].id, i + 1);
      await syncD.recordChapters([chD[i % 3].id], ['progress']);
      await syncD.sync(folder2);
    }
    const idD = await syncD.store.getDeviceId();
    const ownFiles = readdirSync(join(dir, 'shared2')).filter(n =>
      n.includes(`-${idD}-`),
    );
    assert.ok(
      ownFiles.length < 5,
      `D should have few files left, has ${ownFiles.length}`,
    );
    const fDb = new Db(join(dir, 'F.db'));
    const freshF = new DesktopSync(fDb, 'F');
    await freshF.enable();
    await freshF.sync(folder2);
    await syncE.sync(folder2);
    const fNovel = fDb.findNovel('src', '/long')!;
    const want = D.db
      .getChapters(nD)
      .map(c => c.progress)
      .join(',');
    assert.equal(
      fDb
        .getChapters(fNovel.id)
        .map(c => c.progress)
        .join(','),
      want,
    );
    assert.equal(
      E.db
        .getChapters(E.db.findNovel('src', '/long')!.id)
        .map(c => c.progress)
        .join(','),
      want,
    );
    console.log(
      `  ok: D keeps ${ownFiles.length} file(s); a new device and an old one both end at progress ${want}`,
    );

    step('Reading time: each device sends its own, the totals add up.');
    const folder3 = new FolderTransport(join(dir, 'shared3'));
    const G = device(dir, 'G');
    const H = device(dir, 'H');
    const timeOf = (db: Db) => {
      const novel = db.findNovel('src', '/time')!;
      const days = db.raw
        .prepare('SELECT SUM(ms) AS ms FROM ReadingDay WHERE novelId = ?')
        .get(novel.id) as { ms: number };
      return `${db
        .getChapters(novel.id)
        .map(c => c.timeSpent)
        .join(',')} day:${days.ms}`;
    };
    const gChapters = G.db.getChapters(addNovel(G.db, '/time', 2));
    const hChapters = H.db.getChapters(addNovel(H.db, '/time', 2));
    await G.sync.enable();
    await H.sync.enable();
    G.db.addReadingTime(gChapters[0].id, 90);
    await G.sync.recordTime(gChapters[0].id);
    H.db.addReadingTime(hChapters[0].id, 30);
    await H.sync.recordTime(hChapters[0].id);
    H.db.addReadingTime(hChapters[1].id, 60);
    await H.sync.recordTime(hChapters[1].id);
    await G.sync.sync(folder3);
    await H.sync.sync(folder3);
    await G.sync.sync(folder3);
    assert.equal(timeOf(G.db), '120,60 day:180000');
    assert.equal(timeOf(H.db), '120,60 day:180000');

    await tick();
    G.db.addReadingTime(gChapters[0].id, 10);
    await G.sync.recordTime(gChapters[0].id);
    await G.sync.sync(folder3);
    await H.sync.sync(folder3);
    assert.equal(timeOf(H.db), '130,60 day:190000', 'no double counting');

    // The one-time catch-up after updating re-reads everything: no change.
    H.sync.store.setMeta('timeSync', null);
    G.sync.store.setMeta('timeSync', null);
    await H.sync.sync(folder3);
    await G.sync.sync(folder3);
    await H.sync.sync(folder3);
    assert.equal(timeOf(G.db), '130,60 day:190000');
    assert.equal(timeOf(H.db), '130,60 day:190000');
    console.log('  ok: 90 s + 30 s + 60 s + 10 s add up on both devices');

    // The stats page shows the combined daily time on both devices.
    for (const d of [G, H]) {
      const r = d.db.readingSummary();
      assert.deepEqual(
        [r.todayMs, r.last7Ms, r.last30Ms, r.streak, r.days.length],
        [190000, 190000, 190000, 1, 30],
      );
    }
    console.log('  ok: stats show 3 min 10 s today on both devices');

    for (const d of [A, B, C, D, E, G, H]) d.db.close();
    fDb.close();
    console.log('\n✔ sync checks passed');
  } catch (e) {
    // Report the failure itself, not the cleanup error of open databases.
    console.error('\n✘', e);
    process.exit(1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

main().catch(e => {
  console.error('\n✘', e);
  process.exit(1);
});
