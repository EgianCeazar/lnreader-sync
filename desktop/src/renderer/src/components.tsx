import { useEffect, useState, type ReactNode } from 'react';
import type { Category, Chapter } from '@shared/types';
import type { LibraryDisplay } from '@shared/settings';
import { Icon } from './icons';
import { errorText, toast } from './state';
import { Modal } from './ui';
import { imageUrl } from './util';

export function Cover({
  src,
  pluginId,
  alt,
  className,
}: {
  src: string | null | undefined;
  pluginId: string;
  alt: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const url = imageUrl(src, pluginId);
  const cls = 'cover' + (className ? ' ' + className : '');
  if (!url || failed)
    return (
      <div className={cls + ' placeholder'} aria-hidden>
        {alt.slice(0, 1)}
      </div>
    );
  return (
    <img
      className={cls}
      src={url}
      alt=""
      loading="lazy"
      draggable={false}
      onError={() => setFailed(true)}
    />
  );
}

export function NovelCard(props: {
  name: string;
  cover?: string | null;
  pluginId: string;
  display?: LibraryDisplay;
  unread?: number;
  downloaded?: number;
  subtitle?: ReactNode;
  inLibrary?: boolean;
  selected?: boolean;
  onClick: (e: React.MouseEvent) => void;
  onContextMenu?: (e: React.MouseEvent) => void;
  onContinue?: () => void;
}) {
  const display = props.display ?? 'comfortable';
  const badges = (
    <span className="badges">
      {props.unread ? (
        <span className="badge unread" title={`${props.unread} unread`}>
          {props.unread}
        </span>
      ) : null}
      {props.downloaded ? (
        <span
          className="badge downloaded"
          title={`${props.downloaded} downloaded`}
        >
          {props.downloaded}
        </span>
      ) : null}
      {props.inLibrary ? <span className="badge lib">In library</span> : null}
    </span>
  );
  const resume = props.onContinue && (
    <span
      className="card-resume"
      role="button"
      title="Continue reading"
      onClick={e => {
        e.stopPropagation();
        props.onContinue!();
      }}
    >
      <Icon name="play" size={20} />
    </span>
  );

  if (display === 'list') {
    return (
      <button
        className={'list-card' + (props.selected ? ' selected' : '')}
        onClick={props.onClick}
        onContextMenu={props.onContextMenu}
        title={props.name}
      >
        <Cover src={props.cover} pluginId={props.pluginId} alt={props.name} />
        <span className="list-card-text">
          <span className="list-card-title">{props.name}</span>
          {props.subtitle && (
            <span className="muted small">{props.subtitle}</span>
          )}
        </span>
        {badges}
        {resume}
      </button>
    );
  }
  return (
    <button
      className={`card card-${display}` + (props.selected ? ' selected' : '')}
      onClick={props.onClick}
      onContextMenu={props.onContextMenu}
      title={props.name}
    >
      <span className="card-cover">
        <Cover src={props.cover} pluginId={props.pluginId} alt={props.name} />
        {badges}
        {resume}
        {display === 'compact' && (
          <span className="card-title overlay">{props.name}</span>
        )}
        {props.selected && (
          <span className="card-check">
            <Icon name="check" size={18} />
          </span>
        )}
      </span>
      {display === 'comfortable' && (
        <span className="card-title">{props.name}</span>
      )}
    </button>
  );
}

/** The chapter "Continue" opens: the first unread one, else the last. */
export function nextToRead(chapters: Chapter[]): Chapter | undefined {
  return chapters.find(c => c.unread) ?? chapters[chapters.length - 1];
}

/** Picks categories for one or more novels. */
export function CategoryDialog({
  novelIds,
  current,
  onClose,
}: {
  novelIds: number[];
  /** Categories ticked when the dialog opens. */
  current: number[];
  onClose: (changed: boolean) => void;
}) {
  const [cats, setCats] = useState<Category[]>([]);
  const [picked, setPicked] = useState<number[]>(current);
  useEffect(() => {
    window.api.getCategories().then(setCats);
  }, []);
  const save = async () => {
    try {
      for (const id of novelIds)
        await window.api.setNovelCategories(id, picked);
      onClose(true);
    } catch (e) {
      toast(errorText(e), 'error');
    }
  };
  return (
    <Modal
      title={
        novelIds.length > 1
          ? `Categories for ${novelIds.length} novels`
          : 'Set categories'
      }
      onClose={() => onClose(false)}
      actions={
        <>
          <button className="btn ghost" onClick={() => onClose(false)}>
            Cancel
          </button>
          <button className="btn" onClick={save}>
            Save
          </button>
        </>
      }
    >
      <div className="check-list">
        {cats.map(c => (
          <label key={c.id} className="check">
            <input
              type="checkbox"
              checked={picked.includes(c.id)}
              onChange={e =>
                setPicked(p =>
                  e.target.checked ? [...p, c.id] : p.filter(x => x !== c.id),
                )
              }
            />
            {c.name}
          </label>
        ))}
        {cats.length === 0 && <p className="muted">No categories yet.</p>}
      </div>
    </Modal>
  );
}
