import { useState } from 'react';
import { imageUrl } from './util';

export function Cover({
  src,
  pluginId,
  alt,
}: {
  src: string | null | undefined;
  pluginId: string;
  alt: string;
}) {
  const [failed, setFailed] = useState(false);
  const url = imageUrl(src, pluginId);
  if (!url || failed)
    return <div className="cover placeholder">{alt.slice(0, 1)}</div>;
  return (
    <img
      className="cover"
      src={url}
      alt={alt}
      loading="lazy"
      onError={() => setFailed(true)}
    />
  );
}

export function NovelCard(props: {
  name: string;
  cover?: string | null;
  pluginId: string;
  badge?: number;
  inLibrary?: boolean;
  onClick: () => void;
}) {
  return (
    <button className="card" onClick={props.onClick} title={props.name}>
      <Cover src={props.cover} pluginId={props.pluginId} alt={props.name} />
      {props.badge ? <span className="badge">{props.badge}</span> : null}
      {props.inLibrary ? <span className="badge lib">In library</span> : null}
      <span className="card-title">{props.name}</span>
    </button>
  );
}
