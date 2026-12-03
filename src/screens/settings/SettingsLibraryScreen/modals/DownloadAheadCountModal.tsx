import React, { useEffect, useState } from 'react';
import { StyleSheet, TextInput } from 'react-native';

import { Dialog } from '@components';
import { useAppSettings } from '@hooks/persisted';
import { DEFAULT_DOWNLOAD_AHEAD_COUNT } from '@hooks/persisted/useSettings';
import { getString } from '@i18n/translations';
import { ThemeColors } from '@theme/types';

interface DownloadAheadCountModalProps {
  visible: boolean;
  hideModal: () => void;
  theme: ThemeColors;
}

const DownloadAheadCountModal: React.FC<DownloadAheadCountModalProps> = ({
  visible,
  hideModal,
  theme,
}) => {
  const { downloadAheadCount = DEFAULT_DOWNLOAD_AHEAD_COUNT, setAppSettings } =
    useAppSettings();
  const [draft, setDraft] = useState(String(downloadAheadCount));

  useEffect(() => {
    if (visible) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setDraft(String(downloadAheadCount));
    }
  }, [visible, downloadAheadCount]);

  const save = () => {
    const n = parseInt(draft, 10);
    if (Number.isFinite(n)) {
      setAppSettings({ downloadAheadCount: Math.min(50, Math.max(1, n)) });
    }
    hideModal();
  };

  return (
    <Dialog.Root visible={visible} onDismiss={hideModal}>
      <Dialog.Header>
        <Dialog.Title>
          {getString('generalSettingsScreen.downloadAheadCount')}
        </Dialog.Title>
        <Dialog.Description>1 - 50</Dialog.Description>
      </Dialog.Header>
      <Dialog.Content>
        <TextInput
          value={draft}
          onChangeText={text => setDraft(text.replace(/[^0-9]/g, ''))}
          onSubmitEditing={save}
          keyboardType="number-pad"
          maxLength={2}
          style={[
            styles.input,
            { color: theme.onSurface, borderColor: theme.outline },
          ]}
          autoFocus
        />
      </Dialog.Content>
      <Dialog.Actions>
        <Dialog.Action title={getString('common.cancel')} onPress={hideModal} />
        <Dialog.Action title={getString('common.ok')} onPress={save} />
      </Dialog.Actions>
    </Dialog.Root>
  );
};

export default DownloadAheadCountModal;

const styles = StyleSheet.create({
  input: {
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderRadius: 8,
    fontSize: 16,
  },
});
