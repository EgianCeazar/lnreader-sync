// Small building blocks: icon buttons, switches, setting rows, menus,
// dialogs.
import {
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { Icon, type IconName } from './icons';

export function IconButton({
  icon,
  title,
  onClick,
  active,
  disabled,
  size = 20,
  className,
}: {
  icon: IconName;
  title: string;
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  active?: boolean;
  disabled?: boolean;
  size?: number;
  className?: string;
}) {
  return (
    <button
      type="button"
      className={
        'icon-btn' +
        (active ? ' active' : '') +
        (className ? ' ' + className : '')
      }
      title={title}
      aria-label={title}
      onClick={onClick}
      disabled={disabled}
    >
      <Icon name={icon} size={size} />
    </button>
  );
}

export function Switch({
  checked,
  onChange,
  disabled,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      className={'switch' + (checked ? ' on' : '')}
      onClick={e => {
        e.stopPropagation();
        onChange(!checked);
      }}
    >
      <span className="switch-thumb" />
    </button>
  );
}

/** A settings line: label + description on the left, control on the right. */
export function Row({
  label,
  desc,
  icon,
  children,
  onClick,
}: {
  label: ReactNode;
  desc?: ReactNode;
  icon?: IconName;
  children?: ReactNode;
  onClick?: () => void;
}) {
  return (
    <div
      className={'set-row' + (onClick ? ' clickable' : '')}
      onClick={onClick}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={e => {
        if (onClick && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          onClick();
        }
      }}
    >
      {icon && <Icon name={icon} className="set-row-icon" />}
      <div className="set-row-text">
        <div className="set-row-label">{label}</div>
        {desc && <div className="set-row-desc">{desc}</div>}
      </div>
      {children && <div className="set-row-control">{children}</div>}
    </div>
  );
}

export function SwitchRow(props: {
  label: ReactNode;
  desc?: ReactNode;
  icon?: IconName;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <Row
      label={props.label}
      desc={props.desc}
      icon={props.icon}
      onClick={() => props.onChange(!props.checked)}
    >
      <Switch checked={props.checked} onChange={props.onChange} />
    </Row>
  );
}

export function SelectRow<T extends string | number>(props: {
  label: ReactNode;
  desc?: ReactNode;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <Row label={props.label} desc={props.desc}>
      <select
        value={String(props.value)}
        onChange={e => {
          const opt = props.options.find(
            o => String(o.value) === e.target.value,
          );
          if (opt) props.onChange(opt.value);
        }}
      >
        {props.options.map(o => (
          <option key={String(o.value)} value={String(o.value)}>
            {o.label}
          </option>
        ))}
      </select>
    </Row>
  );
}

export function SliderRow(props: {
  label: ReactNode;
  desc?: ReactNode;
  value: number;
  min: number;
  max: number;
  step?: number;
  format?: (v: number) => string;
  onChange: (v: number) => void;
}) {
  return (
    <Row label={props.label} desc={props.desc}>
      <div className="slider">
        <input
          type="range"
          min={props.min}
          max={props.max}
          step={props.step ?? 1}
          value={props.value}
          onChange={e => props.onChange(+e.target.value)}
        />
        <span className="slider-value">
          {props.format ? props.format(props.value) : props.value}
        </span>
      </div>
    </Row>
  );
}

export function Segmented<T extends string>(props: {
  value: T;
  options: { value: T; label: string; icon?: IconName }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="segmented" role="radiogroup">
      {props.options.map(o => (
        <button
          type="button"
          key={o.value}
          role="radio"
          aria-checked={props.value === o.value}
          className={props.value === o.value ? 'on' : ''}
          onClick={() => props.onChange(o.value)}
        >
          {o.icon && <Icon name={o.icon} size={18} />}
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Section({
  title,
  children,
}: {
  title?: string;
  children: ReactNode;
}) {
  return (
    <section className="set-section">
      {title && <h3 className="set-section-title">{title}</h3>}
      {children}
    </section>
  );
}

// ---------- menus (right-click and "more" buttons) ----------

export type MenuItem =
  | {
      label: string;
      icon?: IconName;
      onClick: () => void;
      danger?: boolean;
      disabled?: boolean;
    }
  | 'divider';

let openMenuImpl: (x: number, y: number, items: MenuItem[]) => void = () => {};

/** Opens a menu at the mouse (right-click) or under an element. */
export function openMenu(
  e: React.MouseEvent | { x: number; y: number },
  items: MenuItem[],
) {
  if ('preventDefault' in e) {
    e.preventDefault();
    e.stopPropagation();
    const target = e.currentTarget as HTMLElement;
    if (e.type === 'click' && target?.getBoundingClientRect) {
      const r = target.getBoundingClientRect();
      openMenuImpl(r.left, r.bottom + 4, items);
      return;
    }
    openMenuImpl(e.clientX, e.clientY, items);
  } else openMenuImpl(e.x, e.y, items);
}

export function MenuHost() {
  const [menu, setMenu] = useState<{
    x: number;
    y: number;
    items: MenuItem[];
  } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: 0, top: 0 });

  useEffect(() => {
    openMenuImpl = (x, y, items) => setMenu({ x, y, items });
  }, []);

  // Keep the menu inside the window.
  useLayoutEffect(() => {
    if (!menu || !ref.current) return;
    const r = ref.current.getBoundingClientRect();
    const zoom =
      parseFloat(
        getComputedStyle(document.documentElement).getPropertyValue(
          '--ui-scale',
        ),
      ) || 1;
    const vw = window.innerWidth / zoom;
    const vh = window.innerHeight / zoom;
    const x = menu.x / zoom;
    const y = menu.y / zoom;
    setPos({
      left: Math.max(4, Math.min(x, vw - r.width / zoom - 4)),
      top: Math.max(4, y + r.height / zoom > vh ? y - r.height / zoom : y),
    });
    ref.current
      .querySelector<HTMLButtonElement>('button:not(:disabled)')
      ?.focus();
  }, [menu]);

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const buttons = [
          ...(ref.current?.querySelectorAll<HTMLButtonElement>(
            'button:not(:disabled)',
          ) ?? []),
        ];
        const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
        const next =
          buttons[
            (i + (e.key === 'ArrowDown' ? 1 : -1) + buttons.length) %
              buttons.length
          ];
        next?.focus();
      }
    };
    window.addEventListener('mousedown', close);
    window.addEventListener('blur', close);
    window.addEventListener('resize', close);
    window.addEventListener('wheel', close, { passive: true });
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('blur', close);
      window.removeEventListener('resize', close);
      window.removeEventListener('wheel', close);
      window.removeEventListener('keydown', onKey);
    };
  }, [menu]);

  if (!menu) return null;
  return (
    <div
      ref={ref}
      className="menu"
      style={pos}
      role="menu"
      onMouseDown={e => e.stopPropagation()}
      onContextMenu={e => e.preventDefault()}
    >
      {menu.items.map((item, i) =>
        item === 'divider' ? (
          <div key={i} className="menu-divider" />
        ) : (
          <button
            key={i}
            role="menuitem"
            className={'menu-item' + (item.danger ? ' danger' : '')}
            disabled={item.disabled}
            onClick={() => {
              setMenu(null);
              item.onClick();
            }}
          >
            {item.icon ? (
              <Icon name={item.icon} size={18} />
            ) : (
              <span className="menu-icon-gap" />
            )}
            {item.label}
          </button>
        ),
      )}
    </div>
  );
}

// ---------- dialogs ----------

export function Modal({
  title,
  children,
  onClose,
  actions,
  wide,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  actions?: ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div
        className={'modal' + (wide ? ' wide' : '')}
        role="dialog"
        aria-label={title}
        onMouseDown={e => e.stopPropagation()}
      >
        <h2>{title}</h2>
        <div className="modal-body">{children}</div>
        {actions && <div className="modal-actions">{actions}</div>}
      </div>
    </div>
  );
}

interface ConfirmOptions {
  title: string;
  message?: ReactNode;
  confirmLabel?: string;
  danger?: boolean;
}
let confirmImpl: (o: ConfirmOptions) => Promise<boolean> = async () => false;
let promptImpl: (o: {
  title: string;
  label?: string;
  value?: string;
  confirmLabel?: string;
}) => Promise<string | null> = async () => null;

export const confirmDialog = (o: ConfirmOptions) => confirmImpl(o);
export const promptDialog = (o: {
  title: string;
  label?: string;
  value?: string;
  confirmLabel?: string;
}) => promptImpl(o);

export function DialogHost() {
  const [confirm, setConfirm] = useState<
    (ConfirmOptions & { resolve: (v: boolean) => void }) | null
  >(null);
  const [prompt, setPrompt] = useState<{
    title: string;
    label?: string;
    value: string;
    confirmLabel?: string;
    resolve: (v: string | null) => void;
  } | null>(null);

  useEffect(() => {
    confirmImpl = o => new Promise(resolve => setConfirm({ ...o, resolve }));
    promptImpl = o =>
      new Promise(resolve =>
        setPrompt({ ...o, value: o.value ?? '', resolve }),
      );
  }, []);

  return (
    <>
      {confirm && (
        <Modal
          title={confirm.title}
          onClose={() => {
            confirm.resolve(false);
            setConfirm(null);
          }}
          actions={
            <>
              <button
                className="btn ghost"
                onClick={() => {
                  confirm.resolve(false);
                  setConfirm(null);
                }}
              >
                Cancel
              </button>
              <button
                autoFocus
                className={'btn' + (confirm.danger ? ' danger' : '')}
                onClick={() => {
                  confirm.resolve(true);
                  setConfirm(null);
                }}
              >
                {confirm.confirmLabel ?? 'OK'}
              </button>
            </>
          }
        >
          {confirm.message && <div className="muted">{confirm.message}</div>}
        </Modal>
      )}
      {prompt && (
        <Modal
          title={prompt.title}
          onClose={() => {
            prompt.resolve(null);
            setPrompt(null);
          }}
        >
          <form
            className="prompt-form"
            onSubmit={e => {
              e.preventDefault();
              prompt.resolve(prompt.value.trim() || null);
              setPrompt(null);
            }}
          >
            {prompt.label && <label className="muted">{prompt.label}</label>}
            <input
              autoFocus
              value={prompt.value}
              onChange={e => setPrompt({ ...prompt, value: e.target.value })}
            />
            <div className="modal-actions">
              <button
                type="button"
                className="btn ghost"
                onClick={() => {
                  prompt.resolve(null);
                  setPrompt(null);
                }}
              >
                Cancel
              </button>
              <button className="btn">{prompt.confirmLabel ?? 'Save'}</button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}

export function EmptyState({
  icon,
  title,
  children,
}: {
  icon: IconName;
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="empty">
      <Icon name={icon} size={48} />
      <p className="empty-title">{title}</p>
      {children}
    </div>
  );
}

export function PageHeader({
  title,
  children,
  back,
}: {
  title: ReactNode;
  children?: ReactNode;
  back?: () => void;
}) {
  return (
    <header className="page-header">
      {back && <IconButton icon="back" title="Back (Alt+←)" onClick={back} />}
      <h1>{title}</h1>
      <div className="page-header-actions">{children}</div>
    </header>
  );
}

export function SearchBox({
  value,
  onChange,
  placeholder,
  inputRef,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  inputRef?: React.Ref<HTMLInputElement>;
}) {
  return (
    <div className="searchbox">
      <Icon name="search" size={18} />
      <input
        ref={inputRef}
        data-search
        placeholder={placeholder}
        value={value}
        onChange={e => onChange(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Escape' && value) {
            e.stopPropagation();
            onChange('');
          }
        }}
      />
      {value && (
        <button
          type="button"
          className="searchbox-clear"
          title="Clear"
          onClick={() => onChange('')}
        >
          <Icon name="close" size={16} />
        </button>
      )}
    </div>
  );
}

export function Progress({ value, max }: { value: number; max: number }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return (
    <div className="progress">
      <div className="progress-bar" style={{ width: pct + '%' }} />
    </div>
  );
}
