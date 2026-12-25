import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = 'progress-v1';

export type Progress = {
  /** collectionId -> last opened item id */
  last: Record<string, string>;
  /** item ids listened to the end */
  done: Record<string, true>;
};

const empty: Progress = { last: {}, done: {} };

export async function loadProgress(): Promise<Progress> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (raw) return { ...empty, ...JSON.parse(raw) };
  } catch {}
  return empty;
}

export async function saveProgress(p: Progress): Promise<void> {
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify(p));
  } catch {}
}
