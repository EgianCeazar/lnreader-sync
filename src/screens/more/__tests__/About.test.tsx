import type { ReactNode } from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';

import { showToast } from '@utils/showToast';
import {
  fetchLatestRelease,
  ignoreUpdateVersion,
  isNewerVersion,
} from '@components/AppUpdateChecker/useAppUpdateChecker';
import AboutScreen from '../About';

jest.mock('@components/AppUpdateChecker/useAppUpdateChecker', () => ({
  currentAppVersion: '0.2.5',
  fetchLatestRelease: jest.fn(),
  ignoreUpdateVersion: jest.fn(),
  isNewerVersion: jest.fn(),
}));

jest.mock('@components/AppUpdateChecker/AppUpdateDialog', () => {
  const ReactModule = jest.requireActual<typeof import('react')>('react');
  const { Pressable, Text, View } =
    jest.requireActual<typeof import('react-native')>('react-native');
  return function MockAppUpdateDialog({
    release,
    onIgnore,
  }: {
    release: { tag_name: string };
    onIgnore: () => void;
  }) {
    return ReactModule.createElement(
      View,
      null,
      ReactModule.createElement(Text, null, `Update ${release.tag_name}`),
      ReactModule.createElement(
        Pressable,
        { onPress: onIgnore },
        ReactModule.createElement(Text, null, 'Skip'),
      ),
    );
  };
});

jest.mock('@hooks/persisted', () => ({ useTheme: () => ({}) }));

jest.mock('@i18n/translations', () => ({
  getString: (key: string, values?: { version?: string }) =>
    values?.version ? `${key} ${values.version}` : key,
}));

jest.mock('@utils/showToast', () => ({ showToast: jest.fn() }));

jest.mock('@env', () => ({}));

jest.mock('./../components/MoreHeader', () => ({ MoreHeader: () => null }));

jest.mock('@components', () => {
  const ReactModule = jest.requireActual<typeof import('react')>('react');
  const { Pressable, Text, View } =
    jest.requireActual<typeof import('react-native')>('react-native');
  const PassThrough = ({ children }: { children: ReactNode }) =>
    ReactModule.createElement(View, null, children);
  return {
    SafeAreaView: PassThrough,
    List: {
      Section: PassThrough,
      Divider: () => null,
      Item: ({
        title,
        description,
        onPress,
      }: {
        title: string;
        description?: string;
        onPress?: () => void;
      }) =>
        ReactModule.createElement(
          Pressable,
          { onPress },
          ReactModule.createElement(Text, null, title),
          description
            ? ReactModule.createElement(Text, null, description)
            : null,
        ),
    },
  };
});

const release = { tag_name: 'v0.2.6', body: 'Notes' };

const renderAbout = () =>
  render(<AboutScreen navigation={{} as never} route={{} as never} />);

describe('AboutScreen check for updates', () => {
  beforeEach(() => jest.clearAllMocks());

  it('shows the current version', () => {
    renderAbout();
    expect(screen.getByText('LNReader Sync v0.2.5')).toBeTruthy();
  });

  it('offers a newer release and can skip it', async () => {
    jest.mocked(fetchLatestRelease).mockResolvedValue(release);
    jest.mocked(isNewerVersion).mockReturnValue(true);
    renderAbout();

    fireEvent.press(screen.getByText('aboutScreen.checkForUpdates'));

    expect(await screen.findByText('Update v0.2.6')).toBeTruthy();
    fireEvent.press(screen.getByText('Skip'));
    expect(ignoreUpdateVersion).toHaveBeenCalledWith('v0.2.6');
    expect(screen.queryByText('Update v0.2.6')).toBeNull();
  });

  it('says when the app is up to date', async () => {
    jest.mocked(fetchLatestRelease).mockResolvedValue({
      ...release,
      tag_name: 'v0.2.5',
    });
    jest.mocked(isNewerVersion).mockReturnValue(false);
    renderAbout();

    fireEvent.press(screen.getByText('aboutScreen.checkForUpdates'));

    expect(await screen.findByText('LNReader Sync v0.2.5')).toBeTruthy();
    expect(showToast).toHaveBeenCalledWith('aboutScreen.upToDate 0.2.5');
    expect(screen.queryByText(/^Update /)).toBeNull();
  });

  it('says when the check fails', async () => {
    jest.mocked(fetchLatestRelease).mockRejectedValue(new Error('offline'));
    renderAbout();

    fireEvent.press(screen.getByText('aboutScreen.checkForUpdates'));

    expect(await screen.findByText('LNReader Sync v0.2.5')).toBeTruthy();
    expect(showToast).toHaveBeenCalledWith('aboutScreen.updateCheckFailed');
  });
});
