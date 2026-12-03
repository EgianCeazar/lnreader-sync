// Long-press the app icon: "Continue reading" opens the last chapter read.
// The shortcut opens lnreader://widget/continue, routed by WidgetIntentHandler.
const {
  AndroidConfig,
  withAndroidManifest,
  withDangerousMod,
  withStringsXml,
} = require('@expo/config-plugins');
const fs = require('fs');
const path = require('path');

const shortcutsXml = pkg => `<?xml version="1.0" encoding="utf-8"?>
<shortcuts xmlns:android="http://schemas.android.com/apk/res/android">
  <shortcut
    android:shortcutId="continue_reading"
    android:enabled="true"
    android:icon="@mipmap/ic_launcher_round"
    android:shortcutShortLabel="@string/shortcut_continue_short"
    android:shortcutLongLabel="@string/shortcut_continue_long">
    <intent
      android:action="android.intent.action.VIEW"
      android:data="lnreader://widget/continue"
      android:targetPackage="${pkg}"
      android:targetClass="${pkg}.MainActivity" />
  </shortcut>
</shortcuts>
`;

const withShortcutStrings = config =>
  withStringsXml(config, config => {
    for (const [name, value] of [
      ['shortcut_continue_short', 'Continue reading'],
      ['shortcut_continue_long', 'Continue reading'],
    ]) {
      config.modResults = AndroidConfig.Strings.setStringItem(
        [{ $: { name }, _: value }],
        config.modResults,
      );
    }
    return config;
  });

const withShortcutsFile = config =>
  withDangerousMod(config, [
    'android',
    async config => {
      const dir = path.join(
        config.modRequest.platformProjectRoot,
        'app/src/main/res/xml',
      );
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(
        path.join(dir, 'shortcuts.xml'),
        shortcutsXml(config.android.package),
      );
      return config;
    },
  ]);

const withShortcutsMetaData = config =>
  withAndroidManifest(config, config => {
    const activity = AndroidConfig.Manifest.getMainActivityOrThrow(
      config.modResults,
    );
    activity['meta-data'] = (activity['meta-data'] ?? []).filter(
      m => m.$['android:name'] !== 'android.app.shortcuts',
    );
    activity['meta-data'].push({
      $: {
        'android:name': 'android.app.shortcuts',
        'android:resource': '@xml/shortcuts',
      },
    });
    return config;
  });

module.exports = config =>
  withShortcutsMetaData(withShortcutsFile(withShortcutStrings(config)));
