// Backup reading-time units (offline): the phone stores Chapter.timeSpent in
// ms, the PC in seconds, so backups carry ms and the PC converts both ways.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { Db } from '../src/main/db';
import { exportBackup, importBackup } from '../src/main/backup';
import type { Library } from '../src/main/library';
import type { PluginManager } from '../src/main/plugins/manager';

const plugins = {
  getInstalled: () => [],
  isInstalled: () => true,
  install: async () => {},
} as unknown as PluginManager;
const library = {
  novelDir: (pluginId: string, id: number) => join(tmpdir(), pluginId, `${id}`),
} as unknown as Library;

/** A backup zip with one novel of one chapter, in the given manifest. */
function backupZip(file: string, appVersion: string, timeSpent: number) {
  const json = (v: unknown) => strToU8(JSON.stringify(v));
  writeFileSync(
    file,
    zipSync({
      'Version.json': json({ appVersion, formatVersion: 2, sections: {} }),
      NovelAndChapters: {
        '7.json': json({
          id: 7,
          pluginId: 'src',
          path: '/n',
          name: 'N',
          inLibrary: true,
          chapters: [{ path: '/1', name: 'One', unread: false, timeSpent }],
        }),
      },
    }),
  );
  return file;
}

async function importedSeconds(dir: string, name: string, zip: string) {
  const db = new Db(join(dir, `${name}.db`));
  await importBackup(zip, db, library, plugins);
  const novel = db.getAllNovels()[0];
  const seconds = db.getChapters(novel.id)[0].timeSpent;
  db.close();
  return seconds;
}

async function main() {
  const dir = mkdtempSync(join(tmpdir(), 'lnr-backup-'));
  try {
    // PC export writes ms and marks the unit.
    const db = new Db(join(dir, 'a.db'));
    const nid = db.upsertNovel({
      pluginId: 'src',
      path: '/n',
      name: 'N',
      inLibrary: true,
    });
    db.mergeChapters(nid, [{ path: '/1', name: 'One' }]);
    db.addReadingTime(db.getChapters(nid)[0].id, 90);
    const zip = exportBackup(join(dir, 'pc.zip'), db, plugins, dir, '0.2.4');
    db.close();
    const entries = unzipSync(readFileSync(zip));
    const manifest = JSON.parse(strFromU8(entries['Version.json']));
    assert.equal(manifest.timeSpentUnit, 'ms');
    const file = Object.keys(entries).find(n =>
      /^NovelAndChapters\/.+\.json$/.test(n),
    )!;
    const exported = JSON.parse(strFromU8(entries[file]));
    assert.equal(exported.chapters[0].timeSpent, 90_000);
    console.log('  ok: PC export writes 90 s as 90000 ms');

    // ...and the PC reads its own backup back as seconds.
    assert.equal(await importedSeconds(dir, 'b', zip), 90);
    console.log('  ok: PC backup imports back as 90 s');

    // Phone backups are in ms.
    const phone = backupZip(join(dir, 'phone.zip'), '2.0.0', 600_000);
    assert.equal(await importedSeconds(dir, 'c', phone), 600);
    console.log('  ok: phone backup 600000 ms imports as 600 s');

    // PC backups before 0.2.4 stored seconds and have no unit marker.
    const old = backupZip(join(dir, 'old.zip'), 'desktop-0.2.3', 600);
    assert.equal(await importedSeconds(dir, 'd', old), 600);
    console.log('  ok: old PC backup 600 s imports as 600 s');

    console.log('\n✔ backup checks passed');
  } catch (e) {
    console.error('\n✘', e);
    process.exit(1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

main();
