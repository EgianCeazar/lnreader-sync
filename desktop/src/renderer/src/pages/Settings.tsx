import { useEffect, useState } from 'react';
import {
  DEFAULT_SHORTCUTS,
  DEFAULT_TABS,
  SHORTCUT_LABELS,
  type AppSettings,
  type NavPosition,
  type ShortcutAction,
} from '@shared/settings';
import type { Category, ImportResult, Repository } from '@shared/types';
import { TAB_INFO, type Navigate } from '../App';
import { Icon, type IconName } from '../icons';
import {
  ReaderSettingsBody,
  ReaderSettingsTabs,
  type ReaderTab,
} from '../readerSettings';
import {
  comboFromEvent,
  errorText,
  themeColors,
  toast,
  useSettings,
} from '../state';
import { THEMES } from '../themes';
import {
  confirmDialog,
  IconButton,
  PageHeader,
  Row,
  Section,
  Segmented,
  SelectRow,
  SliderRow,
  Switch,
  SwitchRow,
} from '../ui';
import { SyncPanel } from './SyncPanel';
import { UpdateRow, usePluginUpdateCount } from '../updates';

export type SettingsSection =
  | 'general'
  | 'appearance'
  | 'layout'
  | 'library'
  | 'reader'
  | 'backup'
  | 'repositories'
  | 'shortcuts'
  | 'advanced';

const SECTIONS: {
  id: SettingsSection;
  label: string;
  icon: IconName;
  desc: string;
}[] = [
  {
    id: 'general',
    label: 'General',
    icon: 'tune',
    desc: 'Novel page, dates, time tracking',
  },
  {
    id: 'appearance',
    label: 'Appearance',
    icon: 'palette',
    desc: 'Theme, colours, size',
  },
  {
    id: 'layout',
    label: 'Layout',
    icon: 'layout',
    desc: 'Tab bar position, tabs',
  },
  {
    id: 'library',
    label: 'Library & updates',
    icon: 'library',
    desc: 'Display, badges, updates, downloads',
  },
  {
    id: 'reader',
    label: 'Reader',
    icon: 'source',
    desc: 'Text, colours, read aloud',
  },
  {
    id: 'backup',
    label: 'Sync & backup',
    icon: 'sync',
    desc: 'Google Drive sync, backups',
  },
  {
    id: 'repositories',
    label: 'Repositories',
    icon: 'extensions',
    desc: 'Extension sources',
  },
  {
    id: 'shortcuts',
    label: 'Keyboard shortcuts',
    icon: 'keyboard',
    desc: 'Change any shortcut',
  },
  {
    id: 'advanced',
    label: 'Advanced',
    icon: 'database',
    desc: 'Network, data, cleanup',
  },
];

export function SettingsPage({
  section = 'general',
  go,
  back,
}: {
  section?: SettingsSection;
  go: Navigate;
  back?: () => void;
}) {
  const current = SECTIONS.find(s => s.id === section) ?? SECTIONS[0];
  return (
    <div className="page settings">
      <PageHeader title="Settings" back={back} />
      <div className="settings-layout">
        <nav className="settings-nav">
          {SECTIONS.map(s => (
            <button
              key={s.id}
              className={
                'settings-nav-item' + (s.id === current.id ? ' active' : '')
              }
              onClick={() => go({ name: 'settings', section: s.id })}
            >
              <Icon name={s.icon} />
              <span>
                <span className="settings-nav-label">{s.label}</span>
                <span className="settings-nav-desc">{s.desc}</span>
              </span>
            </button>
          ))}
          <button
            className="settings-nav-item"
            onClick={() => go({ name: 'about' })}
          >
            <Icon name="about" />
            <span>
              <span className="settings-nav-label">About</span>
              <span className="settings-nav-desc">Version, links</span>
            </span>
          </button>
        </nav>
        <div className="settings-body">
          <h2 className="settings-title">{current.label}</h2>
          {current.id === 'general' && <General />}
          {current.id === 'appearance' && <Appearance />}
          {current.id === 'layout' && <Layout />}
          {current.id === 'library' && <LibrarySettings />}
          {current.id === 'reader' && <ReaderSection />}
          {current.id === 'backup' && <Backup />}
          {current.id === 'repositories' && <Repositories />}
          {current.id === 'shortcuts' && <Shortcuts />}
          {current.id === 'advanced' && <Advanced />}
        </div>
      </div>
    </div>
  );
}

// ---------- General ----------

function General() {
  const { settings: s, update } = useSettings();
  return (
    <>
      <Section title="App updates">
        <SwitchRow
          label="Update automatically"
          desc="Download new versions from GitHub in the background; they install when you close the app"
          checked={s.autoUpdate}
          onChange={autoUpdate => update({ autoUpdate })}
        />
        <UpdateRow />
      </Section>
      <Section title="Novel page">
        <SelectRow
          label="Default chapter order"
          value={s.chapterSortDesc ? 'desc' : 'asc'}
          options={[
            { value: 'asc', label: 'Oldest first' },
            { value: 'desc', label: 'Newest first' },
          ]}
          onChange={v => update({ chapterSortDesc: v === 'desc' })}
        />
        <SwitchRow
          label="Jump to last read chapter"
          desc="Scroll the chapter list to where you left off"
          checked={s.jumpToLastRead}
          onChange={jumpToLastRead => update({ jumpToLastRead })}
        />
      </Section>
      <Section title="Dates">
        <SelectRow
          label="Date format"
          value={s.dateFormat}
          options={[
            { value: 'relative', label: 'Relative (3 days ago)' },
            { value: 'short', label: new Date().toLocaleDateString() },
            {
              value: 'long',
              label: new Date().toLocaleDateString(undefined, {
                year: 'numeric',
                month: 'long',
                day: 'numeric',
              }),
            },
            { value: 'iso', label: new Date().toISOString().slice(0, 10) },
          ]}
          onChange={dateFormat => update({ dateFormat })}
        />
      </Section>
      <Section title="Privacy">
        <SwitchRow
          label="Incognito mode"
          desc="Reading isn't saved to history or progress"
          checked={s.incognito}
          onChange={incognito => update({ incognito })}
        />
        <SwitchRow
          label="Time tracking"
          desc="Count time spent reading (Statistics)"
          checked={s.timeTracking}
          onChange={timeTracking => update({ timeTracking })}
        />
      </Section>
    </>
  );
}

// ---------- Appearance ----------

function Appearance() {
  const { settings: s, update } = useSettings();
  const systemDark = matchMedia('(prefers-color-scheme: dark)').matches;
  return (
    <>
      <Section title="Theme">
        <Row label="Mode">
          <Segmented
            value={s.themeMode}
            onChange={themeMode => update({ themeMode })}
            options={[
              { value: 'system', label: 'System' },
              { value: 'light', label: 'Light' },
              { value: 'dark', label: 'Dark' },
            ]}
          />
        </Row>
        <div className="theme-grid">
          {THEMES.map(t => {
            const { colors } = themeColors(
              { ...s, themeId: t.id, accentColor: '' },
              systemDark,
            );
            return (
              <button
                key={t.id}
                className={'theme-swatch' + (s.themeId === t.id ? ' on' : '')}
                onClick={() => update({ themeId: t.id })}
                style={{
                  background: colors.background,
                  color: colors.onBackground,
                }}
                title={t.name}
              >
                <span
                  className="swatch-bar"
                  style={{ background: colors.surfaceVariant }}
                >
                  <span style={{ background: colors.primary }} />
                </span>
                <span
                  className="swatch-card"
                  style={{ background: colors.secondaryContainer }}
                />
                <span className="swatch-name">{t.name}</span>
                {s.themeId === t.id && (
                  <span
                    className="swatch-check"
                    style={{
                      background: colors.primary,
                      color: colors.onPrimary,
                    }}
                  >
                    <Icon name="check" size={16} />
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <SwitchRow
          label="Pure black dark mode"
          desc="AMOLED: black background in dark mode"
          checked={s.amoled}
          onChange={amoled => update({ amoled })}
        />
        <Row label="Accent colour" desc="Override the theme's main colour">
          <input
            type="color"
            value={
              s.accentColor || toHex(themeColors(s, systemDark).colors.primary)
            }
            onChange={e => update({ accentColor: e.target.value })}
          />
          {s.accentColor && (
            <button
              className="btn ghost small"
              onClick={() => update({ accentColor: '' })}
            >
              Reset
            </button>
          )}
        </Row>
      </Section>
      <Section title="Size and motion">
        <Row label="Density" desc="Spacing in lists and buttons">
          <Segmented
            value={s.density}
            onChange={density => update({ density })}
            options={[
              { value: 'compact', label: 'Compact' },
              { value: 'normal', label: 'Normal' },
              { value: 'comfortable', label: 'Comfortable' },
            ]}
          />
        </Row>
        <SliderRow
          label="Interface size"
          desc="Ctrl + and Ctrl − also zoom"
          value={s.uiScale}
          min={0.75}
          max={1.5}
          step={0.05}
          format={v => Math.round(v * 100) + '%'}
          onChange={uiScale => update({ uiScale })}
        />
        <SwitchRow
          label="Animations"
          desc="Screen transitions and motion in buttons and menus"
          checked={s.animations}
          onChange={animations => update({ animations })}
        />
      </Section>
    </>
  );
}

// ---------- Layout ----------

const PRESETS: { name: string; desc: string; patch: Partial<AppSettings> }[] = [
  {
    name: 'Classic desktop',
    desc: 'Sidebar on the left with labels',
    patch: { navPosition: 'left', navStyle: 'full', density: 'normal' },
  },
  {
    name: 'Slim sidebar',
    desc: 'Icons only; more room for covers',
    patch: { navPosition: 'left', navStyle: 'icons', density: 'compact' },
  },
  {
    name: 'Phone-like',
    desc: 'Tab bar at the bottom, icons above labels',
    patch: {
      navPosition: 'bottom',
      navStyle: 'collapsible',
      density: 'comfortable',
    },
  },
  {
    name: 'Top bar',
    desc: 'Tabs across the top',
    patch: { navPosition: 'top', navStyle: 'full', density: 'normal' },
  },
];

function Layout() {
  const { settings: s, update } = useSettings();
  const horizontal = s.navPosition === 'top' || s.navPosition === 'bottom';
  const [dragging, setDragging] = useState<number | null>(null);

  const move = (from: number, to: number) => {
    if (to < 0 || to >= s.tabs.length || from === to) return;
    const tabs = [...s.tabs];
    const [t] = tabs.splice(from, 1);
    tabs.splice(to, 0, t);
    update({ tabs });
  };

  return (
    <>
      <Section title="Presets">
        <div className="preset-grid">
          {PRESETS.map(p => (
            <button
              key={p.name}
              className="preset-card"
              onClick={() => update(p.patch)}
            >
              <LayoutPreview position={p.patch.navPosition!} />
              <strong>{p.name}</strong>
              <span className="muted small">{p.desc}</span>
            </button>
          ))}
        </div>
      </Section>
      <Section title="Tab bar">
        <Row label="Position">
          <div className="position-picker">
            {(['left', 'top', 'bottom', 'right'] as NavPosition[]).map(p => (
              <button
                key={p}
                className={
                  'position-option' + (s.navPosition === p ? ' on' : '')
                }
                onClick={() => update({ navPosition: p })}
                title={p[0].toUpperCase() + p.slice(1)}
              >
                <LayoutPreview position={p} />
                <span>{p[0].toUpperCase() + p.slice(1)}</span>
              </button>
            ))}
          </div>
        </Row>
        <Row label="Style">
          <Segmented
            value={s.navStyle}
            onChange={navStyle => update({ navStyle })}
            options={
              horizontal
                ? [
                    { value: 'full', label: 'Icon + label' },
                    { value: 'collapsible', label: 'Label below' },
                    { value: 'icons', label: 'Icons only' },
                  ]
                : [
                    { value: 'full', label: 'Icon + label' },
                    { value: 'collapsible', label: 'Expand on hover' },
                    { value: 'icons', label: 'Icons only' },
                  ]
            }
          />
        </Row>
        <SelectRow
          label="Open on start"
          value={s.startTab}
          options={s.tabs
            .filter(t => t.visible)
            .map(t => ({ value: t.id, label: TAB_INFO[t.id].label }))}
          onChange={startTab => update({ startTab })}
        />
      </Section>
      <Section title="Tabs">
        <p className="muted small">
          Drag to reorder, or use the arrows. Hidden tabs stay reachable from
          More.
        </p>
        <ul className="tab-editor">
          {s.tabs.map((t, i) => (
            <li
              key={t.id}
              draggable
              className={dragging === i ? 'dragging' : ''}
              onDragStart={() => setDragging(i)}
              onDragEnd={() => setDragging(null)}
              onDragOver={e => {
                e.preventDefault();
                if (dragging !== null && dragging !== i) {
                  move(dragging, i);
                  setDragging(i);
                }
              }}
            >
              <Icon name="reorder" className="muted drag-handle" />
              <Icon name={TAB_INFO[t.id].icon} />
              <span className={'tab-editor-name' + (t.visible ? '' : ' muted')}>
                {TAB_INFO[t.id].label}
              </span>
              <IconButton
                icon="up"
                title="Move up"
                disabled={i === 0}
                onClick={() => move(i, i - 1)}
              />
              <IconButton
                icon="down"
                title="Move down"
                disabled={i === s.tabs.length - 1}
                onClick={() => move(i, i + 1)}
              />
              <Switch
                checked={t.visible}
                disabled={
                  t.id === 'more' ||
                  (t.visible && s.tabs.filter(x => x.visible).length === 1)
                }
                onChange={visible => {
                  const tabs = s.tabs.map(x =>
                    x.id === t.id ? { ...x, visible } : x,
                  );
                  update({
                    tabs,
                    startTab:
                      !visible && s.startTab === t.id
                        ? tabs.find(x => x.visible)!.id
                        : s.startTab,
                  });
                }}
              />
            </li>
          ))}
        </ul>
        <div className="actions">
          <button
            className="btn ghost"
            onClick={() =>
              update({
                tabs: DEFAULT_TABS,
                navPosition: 'left',
                navStyle: 'full',
                startTab: 'library',
              })
            }
          >
            Reset layout
          </button>
        </div>
      </Section>
    </>
  );
}

function LayoutPreview({ position }: { position: NavPosition }) {
  return (
    <span className={`layout-preview lp-${position}`}>
      <span className="lp-nav" />
      <span className="lp-content">
        <span />
        <span />
        <span />
        <span />
      </span>
    </span>
  );
}

// ---------- Library & updates ----------

function LibrarySettings() {
  const { settings: s, update } = useSettings();
  const [cats, setCats] = useState<Category[]>([]);
  useEffect(() => {
    window.api.getCategories().then(setCats);
  }, []);

  const cycle = (id: number) => {
    // neither → include → exclude → neither, like LNReader.
    const inc = s.updateIncludeCategories.includes(id);
    const exc = s.updateExcludeCategories.includes(id);
    if (!inc && !exc)
      update({ updateIncludeCategories: [...s.updateIncludeCategories, id] });
    else if (inc)
      update({
        updateIncludeCategories: s.updateIncludeCategories.filter(
          x => x !== id,
        ),
        updateExcludeCategories: [...s.updateExcludeCategories, id],
      });
    else
      update({
        updateExcludeCategories: s.updateExcludeCategories.filter(
          x => x !== id,
        ),
      });
  };

  return (
    <>
      <Section title="Display">
        <SelectRow
          label="Display mode"
          value={s.libraryDisplay}
          options={[
            { value: 'comfortable', label: 'Comfortable grid' },
            { value: 'compact', label: 'Compact grid' },
            { value: 'cover', label: 'Cover only grid' },
            { value: 'list', label: 'List' },
          ]}
          onChange={libraryDisplay => update({ libraryDisplay })}
        />
        <SliderRow
          label="Cover size"
          value={s.coverSize}
          min={90}
          max={260}
          step={10}
          format={v => v + ' px'}
          onChange={coverSize => update({ coverSize })}
        />
        <SwitchRow
          label="Unread badge"
          checked={s.unreadBadge}
          onChange={unreadBadge => update({ unreadBadge })}
        />
        <SwitchRow
          label="Downloaded badge"
          checked={s.downloadBadge}
          onChange={downloadBadge => update({ downloadBadge })}
        />
        <SwitchRow
          label="Number of items in categories"
          checked={s.categoryCounts}
          onChange={categoryCounts => update({ categoryCounts })}
        />
        <SwitchRow
          label="Continue reading buttons"
          desc="A play button on covers and a Resume button for the last chapter you read"
          checked={s.resumeButton}
          onChange={resumeButton => update({ resumeButton })}
        />
      </Section>
      <Section title="Library updates">
        <SwitchRow
          label="Update library on launch"
          checked={s.updateOnLaunch}
          onChange={updateOnLaunch => update({ updateOnLaunch })}
        />
        <SelectRow
          label="Automatic updates"
          desc="While the app is open"
          value={s.autoUpdateHours}
          options={[
            { value: 0, label: 'Off' },
            { value: 6, label: 'Every 6 hours' },
            { value: 12, label: 'Every 12 hours' },
            { value: 24, label: 'Daily' },
            { value: 48, label: 'Every 2 days' },
            { value: 168, label: 'Weekly' },
          ]}
          onChange={autoUpdateHours => update({ autoUpdateHours })}
        />
        <SwitchRow
          label='Skip "Completed" novels'
          checked={s.updateSkipCompleted}
          onChange={updateSkipCompleted => update({ updateSkipCompleted })}
        />
        <SwitchRow
          label="Skip novels with unread chapters"
          checked={s.updateSkipUnread}
          onChange={updateSkipUnread => update({ updateSkipUnread })}
        />
        <SwitchRow
          label="Skip novels you haven't started"
          checked={s.updateSkipNotStarted}
          onChange={updateSkipNotStarted => update({ updateSkipNotStarted })}
        />
        <Row
          label="Categories"
          desc="Click to cycle: included → excluded → neither. Excluded wins."
        />
        <div className="chip-row">
          {cats.map(c => {
            const inc = s.updateIncludeCategories.includes(c.id);
            const exc = s.updateExcludeCategories.includes(c.id);
            return (
              <button
                key={c.id}
                className={'chip' + (inc ? ' on' : exc ? ' off' : '')}
                onClick={() => cycle(c.id)}
              >
                {inc && <Icon name="check" size={16} />}
                {exc && <Icon name="close" size={16} />}
                {c.name}
              </button>
            );
          })}
        </div>
      </Section>
      <Section title="Downloads">
        <SwitchRow
          label="Download new chapters"
          desc="After a library update"
          checked={s.autoDownloadNew}
          onChange={autoDownloadNew => update({ autoDownloadNew })}
        />
        <SwitchRow
          label="Download ahead while reading"
          desc="When you open a chapter, the next ones are downloaded in the background"
          checked={s.downloadAhead}
          onChange={downloadAhead => update({ downloadAhead })}
        />
        {s.downloadAhead && (
          <>
            <SliderRow
              label="Chapters to keep ahead"
              value={s.downloadAheadCount}
              min={1}
              max={50}
              step={1}
              format={v => (v === 1 ? '1 chapter' : v + ' chapters')}
              onChange={downloadAheadCount => update({ downloadAheadCount })}
            />
            <SwitchRow
              label="Only novels in the library"
              desc="Don't download ahead for novels you're just trying out"
              checked={s.downloadAheadLibraryOnly}
              onChange={downloadAheadLibraryOnly =>
                update({ downloadAheadLibraryOnly })
              }
            />
            <SwitchRow
              label="Skip chapters already read"
              checked={s.downloadAheadSkipRead}
              onChange={downloadAheadSkipRead =>
                update({ downloadAheadSkipRead })
              }
            />
          </>
        )}
        <SliderRow
          label="Chapter download cooldown"
          desc="Wait between downloads; very short waits can get you rate-limited by sites"
          value={s.downloadCooldown}
          min={0}
          max={10}
          step={0.5}
          format={v => v + ' s'}
          onChange={downloadCooldown => update({ downloadCooldown })}
        />
      </Section>
    </>
  );
}

// ---------- Reader ----------

function ReaderSection() {
  const [tab, setTab] = useState<ReaderTab>('display');
  const { settings } = useSettings();
  const r = settings.reader;
  return (
    <>
      <div
        className="reader-preview"
        style={{
          background: r.bg,
          color: r.fg,
          fontFamily: r.font || 'inherit',
          fontSize: r.fontSize,
          lineHeight: r.lineHeight,
          textAlign: r.textAlign,
        }}
      >
        <p style={{ marginBottom: r.paragraphSpacing + 'em' }}>
          The rain had not stopped for three days. Lin pulled the hood of her
          cloak lower and stepped into the inn, shaking water from her boots.
        </p>
        <p>"A room," she said, "and whatever is warm."</p>
      </div>
      <ReaderSettingsTabs tab={tab} onTab={setTab} />
      <ReaderSettingsBody tab={tab} />
    </>
  );
}

// ---------- Sync & backup ----------

function Backup() {
  const { settings: s, update } = useSettings();
  const [busy, setBusy] = useState(false);
  const [folder, setFolder] = useState('');
  useEffect(() => {
    window.api.getBackupFolder().then(setFolder);
  }, [s.backupFolder]);
  const describe = (r: ImportResult) =>
    `Imported ${r.novels} novels (${r.chapters} chapters) and ${r.categories} categories. ` +
    `Installed ${r.pluginsInstalled} plugins.` +
    (r.failedNovels ? ` ${r.failedNovels} novels failed.` : '') +
    (r.pluginsFailed.length
      ? ` Could not install: ${r.pluginsFailed.join(', ')}.`
      : '');
  const act = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      toast(errorText(e), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <SyncPanel />
      <Section title="Reading on other devices">
        <SwitchRow
          label="Offer to continue where you left off"
          desc="When the phone has read further, show a card to jump to that chapter"
          checked={s.continuePrompt}
          onChange={continuePrompt => update({ continuePrompt })}
        />
      </Section>
      <Section title="Automatic backups">
        <SelectRow
          label="Back up"
          desc={
            s.lastAutoBackup
              ? `Last backup: ${new Date(s.lastAutoBackup).toLocaleString()}`
              : 'No automatic backup yet'
          }
          value={s.autoBackup}
          options={[
            { value: 'off', label: 'Never' },
            { value: 'daily', label: 'Every day' },
            { value: 'weekly', label: 'Every week' },
          ]}
          onChange={autoBackup => update({ autoBackup })}
        />
        <Row
          icon="folder"
          label="Backup folder"
          desc={folder}
          onClick={() =>
            window.api
              .chooseBackupFolder()
              .catch(e => toast(errorText(e), 'error'))
          }
        />
        <SelectRow
          label="Keep"
          value={s.backupKeep}
          options={[3, 5, 10, 20].map(n => ({
            value: n,
            label: `Newest ${n}`,
          }))}
          onChange={backupKeep => update({ backupKeep })}
        />
        <div className="actions">
          <button
            className="btn"
            disabled={busy}
            onClick={() =>
              act(async () => {
                const f = await window.api.backupNow();
                toast(`Saved ${f}`);
              })
            }
          >
            Back up now
          </button>
          <button
            className="btn ghost"
            onClick={() => window.api.openBackupFolder()}
          >
            Open folder
          </button>
        </div>
        <p className="muted small">
          A backup holds your library, reading progress, categories and
          extensions (not downloaded chapters). Sync isn't a backup: a mistake
          syncs to every device, so this keeps copies you can go back to.
        </p>
      </Section>
      <Section title="Backup & restore">
        <p className="muted small">
          Uses the same .zip format as LNReader on Android (More → Backup and
          restore). Importing merges into this library: nothing already read
          here becomes unread.
        </p>
        <div className="actions">
          <button
            className="btn"
            disabled={busy}
            onClick={() =>
              act(async () => {
                const r = await window.api.importBackup();
                if (r) toast(describe(r));
              })
            }
          >
            {busy ? 'Working…' : 'Import backup from phone'}
          </button>
          <button
            className="btn ghost"
            disabled={busy}
            onClick={() =>
              act(async () => {
                const f = await window.api.exportBackup();
                if (f) toast(`Saved ${f}`);
              })
            }
          >
            Export backup for phone
          </button>
        </div>
        <p className="muted small">
          Restoring on Android replaces each backed-up novel's chapter list.
          Import the phone's newest backup here first, then export, so reading
          done on the phone isn't lost.
        </p>
      </Section>
    </>
  );
}

// ---------- Repositories ----------

function Repositories() {
  const [repos, setRepos] = useState<Repository[]>([]);
  const [url, setUrl] = useState('');
  const load = () => window.api.listRepositories().then(setRepos);
  useEffect(() => {
    load();
  }, []);
  const act = async (fn: () => Promise<void>) => {
    try {
      await fn();
      await load();
    } catch (e) {
      toast(errorText(e), 'error');
    }
  };
  return (
    <>
      <ExtensionUpdates />
      <RepositoryList repos={repos} url={url} setUrl={setUrl} act={act} />
    </>
  );
}

function ExtensionUpdates() {
  const { settings: s, update } = useSettings();
  const count = usePluginUpdateCount();
  const [checking, setChecking] = useState(false);
  return (
    <Section title="Extension updates">
      <SwitchRow
        label="Check for extension updates"
        desc="Every 12 hours; the Browse tab shows how many have an update"
        checked={s.checkPluginUpdates}
        onChange={checkPluginUpdates => update({ checkPluginUpdates })}
      />
      <SwitchRow
        label="Install updates automatically"
        desc="Update extensions without asking when a new version is found"
        checked={s.autoUpdatePlugins}
        onChange={autoUpdatePlugins => update({ autoUpdatePlugins })}
      />
      <Row
        icon="update"
        label="Check now"
        desc={
          checking
            ? 'Checking…'
            : count
            ? `${count} extension${
                count === 1 ? ' has an update' : 's have updates'
              } (see Browse)`
            : 'All extensions are up to date'
        }
        onClick={async () => {
          setChecking(true);
          try {
            await window.api.checkPluginUpdates();
          } catch (e) {
            toast(errorText(e), 'error');
          } finally {
            setChecking(false);
          }
        }}
      />
    </Section>
  );
}

function RepositoryList({
  repos,
  url,
  setUrl,
  act,
}: {
  repos: Repository[];
  url: string;
  setUrl: (v: string) => void;
  act: (fn: () => Promise<void>) => Promise<void>;
}) {
  return (
    <Section title="Repositories">
      <p className="muted small">
        Repositories list the extensions you can install in Browse. Only add
        repositories you trust: extensions run as code in the app.
      </p>
      <ul className="rows">
        {repos.map(r => (
          <li key={r.id}>
            <div className="row static">
              <div className="row-text">
                <code>{r.url}</code>
              </div>
              <span className="row-actions">
                <IconButton
                  icon="delete"
                  title="Remove"
                  onClick={async () => {
                    if (
                      await confirmDialog({
                        title: 'Remove this repository?',
                        message: 'Installed extensions stay installed.',
                        confirmLabel: 'Remove',
                        danger: true,
                      })
                    )
                      act(() => window.api.removeRepository(r.id));
                  }}
                />
              </span>
            </div>
          </li>
        ))}
      </ul>
      <form
        className="inline-form"
        onSubmit={e => {
          e.preventDefault();
          act(async () => {
            await window.api.addRepository(url);
            setUrl('');
          });
        }}
      >
        <input
          placeholder="https://…/plugins.min.json"
          value={url}
          onChange={e => setUrl(e.target.value)}
        />
        <button className="btn">Add repository</button>
      </form>
    </Section>
  );
}

// ---------- Shortcuts ----------

function Shortcuts() {
  const { settings: s, update } = useSettings();
  const [recording, setRecording] = useState<ShortcutAction | null>(null);

  useEffect(() => {
    if (!recording) return;
    document.body.dataset.recordingShortcut = '1';
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') {
        setRecording(null);
        return;
      }
      const combo = comboFromEvent(e);
      if (!combo || ['Ctrl', 'Alt', 'Shift'].includes(combo)) return;
      const clash = (Object.keys(s.shortcuts) as ShortcutAction[]).find(
        a => a !== recording && s.shortcuts[a] === combo,
      );
      if (clash)
        toast(
          `${combo} was used for "${SHORTCUT_LABELS[clash]}"; that one is now unset.`,
        );
      update({
        shortcuts: {
          ...s.shortcuts,
          ...(clash ? { [clash]: '' } : {}),
          [recording]: combo,
        },
      });
      setRecording(null);
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      delete document.body.dataset.recordingShortcut;
      window.removeEventListener('keydown', onKey, true);
    };
  }, [recording, s.shortcuts, update]);

  return (
    <Section>
      <p className="muted small">
        Click a shortcut, then press the new key combination (Esc cancels).
        Reader shortcuts work while reading; the others work everywhere.
      </p>
      {(Object.keys(SHORTCUT_LABELS) as ShortcutAction[]).map(a => (
        <Row key={a} label={SHORTCUT_LABELS[a]}>
          <button
            className={'kbd-btn' + (recording === a ? ' recording' : '')}
            onClick={() => setRecording(recording === a ? null : a)}
          >
            {recording === a ? (
              'Press keys…'
            ) : s.shortcuts[a] ? (
              <kbd>{s.shortcuts[a]}</kbd>
            ) : (
              <span className="muted">Not set</span>
            )}
          </button>
          {s.shortcuts[a] !== DEFAULT_SHORTCUTS[a] && (
            <IconButton
              icon="refresh"
              title={`Reset to ${DEFAULT_SHORTCUTS[a]}`}
              onClick={() =>
                update({
                  shortcuts: { ...s.shortcuts, [a]: DEFAULT_SHORTCUTS[a] },
                })
              }
            />
          )}
        </Row>
      ))}
      <div className="actions">
        <button
          className="btn ghost"
          onClick={() => update({ shortcuts: DEFAULT_SHORTCUTS })}
        >
          Reset all shortcuts
        </button>
      </div>
    </Section>
  );
}

// ---------- Advanced ----------

function Advanced() {
  const { settings: s, update } = useSettings();
  const [ua, setUa] = useState(s.userAgent);
  const run = async (fn: () => Promise<string | void>) => {
    try {
      const msg = await fn();
      if (msg) toast(msg);
    } catch (e) {
      toast(errorText(e), 'error');
    }
  };
  return (
    <>
      <Section title="Network">
        <SelectRow
          label="DNS over HTTPS"
          desc="Look up site addresses through an encrypted resolver; can get around blocked sites"
          value={s.doh}
          options={[
            { value: 'off', label: 'Off (system)' },
            { value: 'cloudflare', label: 'Cloudflare' },
            { value: 'google', label: 'Google' },
            { value: 'adguard', label: 'AdGuard' },
            { value: 'quad9', label: 'Quad9' },
          ]}
          onChange={doh => update({ doh })}
        />
        <Row
          label="User agent"
          desc="Sent to sources; leave empty for the default (a normal Chrome)"
        />
        <form
          className="inline-form"
          onSubmit={e => {
            e.preventDefault();
            update({ userAgent: ua.trim() });
            toast('User agent saved');
          }}
        >
          <input
            value={ua}
            placeholder="Default"
            onChange={e => setUa(e.target.value)}
          />
          <button className="btn">Save</button>
          {s.userAgent && (
            <button
              type="button"
              className="btn ghost"
              onClick={() => {
                setUa('');
                update({ userAgent: '' });
              }}
            >
              Reset
            </button>
          )}
        </form>
        <Row
          label="Clear cookies and site data"
          desc="Signs you out of sites and resets Cloudflare checks"
          onClick={() =>
            run(async () => {
              if (
                await confirmDialog({
                  title: 'Clear cookies and site data?',
                  confirmLabel: 'Clear',
                })
              ) {
                await window.api.clearWebData();
                return 'Cookies and site data cleared';
              }
            })
          }
        />
      </Section>
      <Section title="Data">
        <Row
          label="Clear cached novels"
          desc="Removes novels that aren't in your library, with their progress and downloads"
          onClick={() =>
            run(async () => {
              if (
                await confirmDialog({
                  title: 'Clear cached novels?',
                  message:
                    'Read and downloaded chapters and progress of non-library novels will be lost.',
                  confirmLabel: 'Clear',
                  danger: true,
                })
              ) {
                const n = await window.api.clearCachedNovels();
                return `Removed ${n} novel${n === 1 ? '' : 's'}`;
              }
            })
          }
        />
        <Row
          label="Delete downloads of read chapters"
          onClick={() =>
            run(async () => {
              const n = await window.api.deleteReadDownloads();
              return `Deleted ${n} chapter${n === 1 ? '' : 's'}`;
            })
          }
        />
        <Row
          label="Clear updates list"
          onClick={() =>
            run(async () => {
              await window.api.clearUpdates();
              return 'Updates list cleared';
            })
          }
        />
        <Row
          label="Recreate database indexes"
          desc="May speed things up with a large library"
          onClick={() =>
            run(async () => {
              await window.api.reindexDatabase();
              return 'Database indexes recreated';
            })
          }
        />
        <Row
          label="Open data folder"
          onClick={() => window.api.openDataFolder()}
        />
        <Row
          label="Open error log"
          desc="logs/main.log: send it along when reporting a problem"
          onClick={() => window.api.openLogFolder()}
        />
      </Section>
    </>
  );
}

/** "rgb(0, 87, 206)" or "#0057ce" → "#0057ce" (what <input type=color> needs). */
function toHex(c: string) {
  const m = c.match(/\d+/g);
  if (!c.startsWith('rgb') || !m) return c;
  return (
    '#' +
    m
      .slice(0, 3)
      .map(n => (+n).toString(16).padStart(2, '0'))
      .join('')
  );
}
