// Remembers the window's size, position and maximised state between runs.
import { readFileSync, writeFileSync } from 'node:fs';
import { screen, type BrowserWindow, type Rectangle } from 'electron';

interface WindowState {
  bounds?: Rectangle;
  maximized?: boolean;
}

export function loadWindowState(file: string): WindowState {
  try {
    const s = JSON.parse(readFileSync(file, 'utf8')) as WindowState;
    // Forget a position that is no longer on any screen (monitor unplugged).
    if (s.bounds) {
      const area = screen.getDisplayMatching(s.bounds).workArea;
      const visible =
        s.bounds.x < area.x + area.width - 80 &&
        s.bounds.x + s.bounds.width > area.x + 80 &&
        s.bounds.y >= area.y - 10 &&
        s.bounds.y < area.y + area.height - 80;
      if (!visible) delete s.bounds;
    }
    return s;
  } catch {
    return {};
  }
}

export function trackWindowState(win: BrowserWindow, file: string) {
  let timer: NodeJS.Timeout | undefined;
  const save = () => {
    if (win.isDestroyed()) return;
    const state: WindowState = {
      bounds: win.getNormalBounds(),
      maximized: win.isMaximized(),
    };
    try {
      writeFileSync(file, JSON.stringify(state));
    } catch {
      // not important enough to report
    }
  };
  const later = () => {
    clearTimeout(timer);
    timer = setTimeout(save, 500);
  };
  win.on('resize', later);
  win.on('move', later);
  win.on('maximize', save);
  win.on('unmaximize', save);
  win.on('close', () => {
    clearTimeout(timer);
    save();
  });
}
