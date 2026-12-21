import { useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { LaunchFolder } from '../../lib/api';
import { fonts, radius, type, usePalette } from '../../lib/theme';
import { Sheet } from '../Sheet';
import { Pressable } from '../Press';
import { Button, SwitchRow } from '../ui';

/**
 * A new NovaCode session, as `nova rc` opens one: a name, one of the folders
 * approved on the computer, and whether it gets its own Git worktree.
 */
export function NewSession({
  open,
  onClose,
  folders,
  onCreate,
}: {
  open: boolean;
  onClose: () => void;
  /** null while the computer is asked; an error message when it could not be. */
  folders: LaunchFolder[] | string | null;
  onCreate: (title: string, folder: string, worktree: boolean) => Promise<void>;
}) {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  const [title, setTitle] = useState('');
  const [picked, setPicked] = useState('');
  const [separate, setSeparate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const list = Array.isArray(folders) ? folders : [];
  // The folder nova rc runs in comes first, and is the default.
  const folder = list.find((f) => f.root === picked) ?? list[0];
  const worktree = separate && !!folder?.worktree;

  const create = async () => {
    if (!folder) return;
    setBusy(true);
    setNote('');
    try {
      await onCreate(title.trim() || 'From phone', folder.root, worktree);
      setTitle('');
    } catch (err) {
      setNote(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={open} onClose={onClose} closeLabel="Close new session" style={[styles.sheet, { paddingBottom: insets.bottom + 16, backgroundColor: palette.ground, borderColor: palette.line }]}>
      <>
        <Text style={[type.title, { color: palette.ink }]}>New session</Text>
        <TextInput
          value={title}
          onChangeText={setTitle}
          placeholder="What is it for?"
          placeholderTextColor={palette.muted}
          accessibilityLabel="Session name"
          style={[styles.field, { color: palette.ink, borderColor: palette.line, backgroundColor: palette.panel }]}
        />
        <Text style={[type.chip, { color: palette.muted }]}>FOLDER</Text>
        {typeof folders === 'string' ? (
          <Text style={[type.meta, { color: palette.proof }]}>{folders}</Text>
        ) : folders === null ? (
          <Text style={[type.meta, { color: palette.muted }]}>Asking the computer…</Text>
        ) : (
          <ScrollView style={styles.folders} contentContainerStyle={styles.folderList} showsVerticalScrollIndicator={false}>
            {list.map((f) => {
              const on = f.root === folder?.root;
              return (
                <Pressable
                  key={f.root}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                  accessibilityLabel={`${f.name}, ${f.root}`}
                  onPress={() => setPicked(f.root)}
                  style={[styles.folder, { borderColor: on ? palette.accent : palette.line, backgroundColor: on ? palette.panel : 'transparent' }]}
                >
                  <Text numberOfLines={1} style={[type.body, { color: palette.ink }]}>
                    {f.name}
                  </Text>
                  <Text numberOfLines={1} style={[type.meta, { color: palette.muted }]}>
                    {f.root}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        )}
        <SwitchRow
          label="Separate worktree"
          caption={folder && !folder.worktree ? 'Needs a Git repository with a commit.' : 'Its own copy and branch, so it never edits the files another session is using.'}
          value={worktree}
          disabled={!folder?.worktree}
          onChange={setSeparate}
        />
        <Text style={[type.meta, { color: palette.muted }]}>Only folders approved in NovaCode are listed. Approvals stay on.</Text>
        {note ? <Text style={[type.meta, { color: palette.proof }]}>{note}</Text> : null}
        <Button label="Start session" busy={busy} disabled={!folder} onPress={create} />
      </>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, borderTopWidth: 1, borderTopLeftRadius: radius.card, borderTopRightRadius: radius.card, padding: 18, gap: 12 },
  field: { borderWidth: 1, minHeight: 44, paddingHorizontal: 16, borderRadius: radius.pill, fontFamily: fonts.mono, fontSize: 14 },
  folders: { maxHeight: 220 },
  folderList: { gap: 6 },
  folder: { borderWidth: 1, borderRadius: radius.field, paddingHorizontal: 12, paddingVertical: 8 },
});
