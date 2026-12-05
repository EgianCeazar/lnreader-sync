import { useState } from 'react';
import { ScrollView, StyleSheet } from 'react-native';

import * as Linking from 'expo-linking';
import { version } from '../../../package.json';

import { getString } from '@i18n/translations';
import { setStringAsync } from 'expo-clipboard';
import { useTheme } from '@hooks/persisted';
import { List, SafeAreaView } from '@components';
import { MoreHeader } from './components/MoreHeader';
import { AboutScreenProps } from '@navigators/types';
import Config from '@env';
import { showToast } from '@utils/showToast';
import AppUpdateDialog from '@components/AppUpdateChecker/AppUpdateDialog';
import {
  type AppRelease,
  currentAppVersion,
  fetchLatestRelease,
  ignoreUpdateVersion,
  isNewerVersion,
} from '@components/AppUpdateChecker/useAppUpdateChecker';

/* eslint-disable import/no-named-as-default-member */
const GIT_HASH = Config.GIT_HASH;
const RELEASE_DATE = Config.RELEASE_DATE;
const BUILD_TYPE = Config.BUILD_TYPE;
/* eslint-enable import/no-named-as-default-member */

const AboutScreen = ({ navigation }: AboutScreenProps) => {
  const theme = useTheme();
  const [checking, setChecking] = useState(false);
  const [update, setUpdate] = useState<AppRelease>();

  const checkForUpdates = async () => {
    if (checking) {
      return;
    }
    setChecking(true);
    try {
      const release = await fetchLatestRelease();
      if (release && isNewerVersion(release.tag_name)) {
        setUpdate(release);
      } else {
        showToast(
          getString('aboutScreen.upToDate', { version: currentAppVersion }),
        );
      }
    } catch {
      showToast(getString('aboutScreen.updateCheckFailed'));
    }
    setChecking(false);
  };

  function getBuildName() {
    if (!GIT_HASH || !RELEASE_DATE || !BUILD_TYPE) {
      return `Custom build ${version}`;
    } else {
      const localDateTime = isNaN(Number(RELEASE_DATE))
        ? RELEASE_DATE
        : new Date(Number(RELEASE_DATE)).toLocaleString();
      if (BUILD_TYPE === 'Release') {
        return `${BUILD_TYPE} ${version} (${localDateTime})`;
      }
      return `${BUILD_TYPE} ${version} (${localDateTime}) Commit: ${GIT_HASH}`;
    }
  }
  return (
    <SafeAreaView excludeTop>
      <MoreHeader
        title={getString('common.about')}
        navigation={navigation}
        theme={theme}
        goBack={true}
      />
      <ScrollView style={styles.flex}>
        <List.Section>
          <List.Item
            title={getString('aboutScreen.version')}
            description={getBuildName()}
            theme={theme}
            onPress={() => {
              setStringAsync(getBuildName());
            }}
          />
          <List.Item
            title={getString('aboutScreen.checkForUpdates')}
            description={
              checking
                ? getString('aboutScreen.checkingForUpdates')
                : `LNReader Sync v${currentAppVersion}`
            }
            onPress={checkForUpdates}
            theme={theme}
          />
          <List.Item
            title={getString('aboutScreen.whatsNew')}
            onPress={() =>
              Linking.openURL(
                `https://github.com/EgianCeazar/lnreader-sync/releases/tag/v${currentAppVersion}`,
              )
            }
            theme={theme}
          />
          <List.Divider theme={theme} />
          <List.Item
            title={getString('aboutScreen.website')}
            description="https://lnreader.app"
            onPress={() => Linking.openURL('https://lnreader.app')}
            theme={theme}
          />
          <List.Item
            title={getString('aboutScreen.discord')}
            description="https://discord.gg/QdcWN4MD63"
            onPress={() => Linking.openURL('https://discord.gg/QdcWN4MD63')}
            theme={theme}
          />
          <List.Item
            title={getString('aboutScreen.github')}
            description="https://github.com/lnreader/lnreader"
            onPress={() =>
              Linking.openURL('https://github.com/lnreader/lnreader')
            }
            theme={theme}
          />
          <List.Item
            title={getString('aboutScreen.plugins')}
            description="https://github.com/lnreader/lnreader-plugins"
            onPress={() =>
              Linking.openURL('https://github.com/lnreader/lnreader-plugins')
            }
            theme={theme}
          />
          <List.Item
            title={getString('aboutScreen.helpTranslate')}
            description="https://crowdin.com/project/lnreader"
            onPress={() =>
              Linking.openURL('https://crowdin.com/project/lnreader')
            }
            theme={theme}
          />
        </List.Section>
      </ScrollView>
      {update ? (
        <AppUpdateDialog
          release={update}
          onDismiss={() => setUpdate(undefined)}
          onIgnore={() => {
            ignoreUpdateVersion(update.tag_name);
            setUpdate(undefined);
          }}
        />
      ) : null}
    </SafeAreaView>
  );
};

export default AboutScreen;

const styles = StyleSheet.create({
  flex: { flex: 1 },
});
