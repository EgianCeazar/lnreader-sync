// End-to-end checks of the core without the UI:
//  1. database merge rules
//  2. a real plugin from the official repository: install, browse, novel, chapter
//  3. backup export → import round trip (into a fresh database)
// Needs network access for step 2. Run with `npm test`.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Db, DEFAULT_REPOSITORY } from '../src/main/db';
import { PluginManager } from '../src/main/plugins/manager';
import { initUserAgent } from '../src/main/plugins/fetch';
import { store } from '../src/main/plugins/storage';
import { Library } from '../src/main/library';
import { exportBackup, importBackup } from '../src/main/backup';

const PLUGIN_ID = process.env.TEST_PLUGIN ?? 'novelbin';

async function main() {
  const dir = mkdtempSync(join(tmpdir(), 'lnr-test-'));
  const step = (s: string) => console.log(`\n▶ ${s}`);
  try {
    initUserAgent();
    store.open(join(dir, 'kv.json'));

    // ---------- 1. merge rules ----------
    step('database merge rules');
    const db = new Db(join(dir, 'a.db'));
    const nid = db.upsertNovel({
      pluginId: 'x',
      path: '/n',
      name: 'N',
      inLibrary: true,
    });
    db.mergeChapters(nid, [
      { path: '/1', name: 'One' },
      { path: '/2', name: 'Two' },
    ]);
    const [c1, c2] = db.getChapters(nid);
    db.saveProgress(c1.id, 100);
    db.saveProgress(c2.id, 40);
    // A refresh from the source must not reset reading state.
    db.mergeChapters(nid, [
      { path: '/1', name: 'One (renamed)' },
      { path: '/2', name: 'Two' },
      { path: '/3', name: 'Three' },
    ]);
    let chs = db.getChapters(nid);
    assert.equal(chs.length, 3);
    assert.equal(chs[0].name, 'One (renamed)');
    assert.equal(chs[0].unread, false);
    assert.equal(chs[1].progress, 40);
    // A backup saying "unread, 10%" must not undo local progress.
    db.mergeChapters(nid, [
      { path: '/2', name: 'Two', unread: true, progress: 10 },
    ]);
    assert.equal(db.getChapter(c2.id)!.progress, 40);
    // ...but a backup saying "read" marks it read.
    db.mergeChapters(nid, [
      { path: '/2', name: 'Two', unread: false, progress: 100 },
    ]);
    assert.equal(db.getChapter(c2.id)!.unread, false);
    chs = db.getChapters(nid);
    console.log(
      '  ok:',
      chs
        .map(
          c => `${c.name}=${c.unread ? 'unread' : 'read'}/${c.progress ?? 0}%`,
        )
        .join(', '),
    );
    db.close();

    // ---------- 2. real plugin ----------
    step(`plugin "${PLUGIN_ID}" from ${DEFAULT_REPOSITORY}`);
    const db2 = new Db(join(dir, 'b.db'));
    const plugins = new PluginManager(join(dir, 'plugins'));
    const repo = await plugins.fetchRepositories([DEFAULT_REPOSITORY]);
    console.log(`  repository lists ${repo.plugins.length} plugins`);
    assert.ok(repo.plugins.length > 50);
    const item = repo.plugins.find(p => p.id === PLUGIN_ID);
    assert.ok(item, `plugin ${PLUGIN_ID} not in repository`);
    await plugins.install(item);
    const plugin = plugins.get(PLUGIN_ID);
    console.log(`  installed ${plugin.name} v${plugin.version}`);

    const popular = await plugin.popularNovels(1, {
      showLatestNovels: false,
      filters: plugin.filters,
    });
    console.log(
      `  popular page 1: ${popular.length} novels, first: ${popular[0]?.name}`,
    );
    assert.ok(popular.length > 0);

    const library = new Library(db2, plugins, join(dir, 'novels'));
    const novel = await library.openNovel(PLUGIN_ID, popular[0].path);
    const chapters = db2.getChapters(novel.id);
    console.log(
      `  novel "${novel.name}" by ${novel.author ?? '?'}: ${
        chapters.length
      } chapters`,
    );
    assert.ok(chapters.length > 0);

    const content = await library.getChapterContent(chapters[0].id);
    const text = content.html
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    console.log(
      `  chapter 1: ${text.length} chars of text, "${text.slice(0, 80)}…"`,
    );
    assert.ok(text.length > 200);
    assert.ok(!/<script/i.test(content.html));
    assert.equal(db2.getChapter(chapters[0].id)!.isDownloaded, true);

    const results = await plugin.searchNovels(
      novel.name.split(' ').slice(0, 2).join(' '),
      1,
    );
    console.log(`  search: ${results.length} results`);

    // ---------- 3. backup round trip ----------
    step('backup export → import');
    db2.setInLibrary(novel.id, true);
    const catId = db2.ensureCategory('Reading');
    db2.setNovelCategories(novel.id, [catId]);
    db2.saveProgress(chapters[0].id, 100);
    if (chapters[1]) db2.saveProgress(chapters[1].id, 55);
    const zip = exportBackup(
      join(dir, 'backup.zip'),
      db2,
      plugins,
      join(dir, 'plugins'),
      '0.1.0',
    );

    const db3 = new Db(join(dir, 'c.db'));
    const plugins3 = new PluginManager(join(dir, 'plugins3'));
    const lib3 = new Library(db3, plugins3, join(dir, 'novels3'));
    const res = await importBackup(zip, db3, lib3, plugins3);
    console.log('  import result:', JSON.stringify(res));
    assert.equal(res.novels, 1);
    assert.equal(res.pluginsInstalled, 1);
    const imported = db3.getLibrary();
    assert.equal(imported.length, 1);
    assert.equal(imported[0].name, novel.name);
    assert.ok(imported[0].categoryIds.includes(db3.ensureCategory('Reading')));
    const ich = db3.getChapters(imported[0].id);
    assert.equal(ich.length, chapters.length);
    assert.equal(ich[0].unread, false);
    if (chapters[1]) assert.equal(ich[1].progress, 55);
    console.log(
      `  ok: ${ich.length} chapters, read state and category preserved`,
    );
    db2.close();
    db3.close();

    console.log('\n✔ all checks passed');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

main().catch(e => {
  console.error('\n✘', e);
  process.exit(1);
});
