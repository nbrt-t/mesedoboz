import { useCallback, useEffect, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { Image } from 'expo-image';
import { useNetworkState } from 'expo-network';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { Catalog, Collection, bundledCatalog, fetchRemoteCatalog, loadCachedCatalog } from './src/catalog';
import { Progress, loadProgress, saveProgress } from './src/progress';
import { Player } from './src/Player';

type Screen =
  | { name: 'home' }
  | { name: 'collection'; collectionId: string }
  | { name: 'player'; collectionId: string; index: number };

export default function App() {
  const [catalog, setCatalog] = useState<Catalog>(bundledCatalog);
  const [progress, setProgress] = useState<Progress>({ last: {}, done: {} });
  const [screen, setScreen] = useState<Screen>({ name: 'home' });
  const net = useNetworkState();
  // Only "definitely offline" counts; unknown (undefined) is treated as online.
  const offline = net.isConnected === false || net.isInternetReachable === false;
  const [refreshing, setRefreshing] = useState(false);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    const remote = await fetchRemoteCatalog();
    // GitHub's CDN may serve an older copy for a few minutes; never go backwards.
    if (remote) setCatalog((cur) => ((remote.version ?? 0) >= (cur.version ?? 0) ? remote : cur));
    setRefreshing(false);
  }, []);

  useEffect(() => {
    loadProgress().then(setProgress);
    // Show the cached copy if it is newer than the bundled one; the network refresh
    // (effect below) only ever replaces it with an equal or newer version.
    loadCachedCatalog().then((cached) => {
      setCatalog((cur) => ((cached.version ?? 0) > (cur.version ?? 0) ? cached : cur));
    });
  }, [refresh]);

  useEffect(() => {
    if (!offline) refresh();
  }, [offline, refresh]);

  const updateProgress = (fn: (p: Progress) => Progress) =>
    setProgress((p) => {
      const next = fn(p);
      saveProgress(next);
      return next;
    });

  const col =
    screen.name === 'home' ? undefined : catalog.collections.find((c) => c.id === screen.collectionId);

  // A remote catalog update may remove the collection currently shown.
  useEffect(() => {
    if (screen.name !== 'home' && !col) setScreen({ name: 'home' });
  }, [screen, col]);

  const openItem = (c: Collection, index: number) => {
    const item = c.items[index];
    if (!item) return;
    updateProgress((p) => ({ ...p, last: { ...p.last, [c.id]: item.id } }));
    setScreen({ name: 'player', collectionId: c.id, index });
  };

  let body: React.ReactNode = null;

  if (screen.name === 'player' && col && col.items[screen.index]) {
    const item = col.items[screen.index];
    const hasPrev = screen.index > 0;
    const hasNext = screen.index < col.items.length - 1;
    body = (
      <Player
        collection={col}
        item={item}
        onBack={() => setScreen({ name: 'collection', collectionId: col.id })}
        onPrev={hasPrev ? () => openItem(col, screen.index - 1) : undefined}
        onNext={hasNext ? () => openItem(col, screen.index + 1) : undefined}
        onEnded={() => {
          updateProgress((p) => ({ ...p, done: { ...p.done, [item.id]: true } }));
          if (hasNext) openItem(col, screen.index + 1);
        }}
        offline={offline}
      />
    );
  } else if (screen.name === 'collection' && col) {
    const color = col.color ?? '#6C5CE7';
    const lastId = progress.last[col.id];
    body = (
      <View key={`collection-${col.id}`} style={[styles.flex, { backgroundColor: color }]}>
        <View style={styles.header}>
          <Pressable onPress={() => setScreen({ name: 'home' })} style={styles.backBtn}>
            <Text style={styles.backText}>‹ Vissza</Text>
          </Pressable>
          <Text style={styles.headerTitle} numberOfLines={1}>
            {col.title}
          </Text>
        </View>
        {offline ? <OfflineBanner /> : null}
        <FlatList
          key={`items-${col.id}`}
          data={col.items}
          keyExtractor={(i) => i.id}
          contentContainerStyle={styles.listPad}
          renderItem={({ item, index }) => {
            const done = !!progress.done[item.id];
            const isLast = item.id === lastId;
            return (
              <Pressable
                onPress={() => openItem(col, index)}
                style={({ pressed }) => [styles.row, isLast && styles.rowLast, pressed && styles.rowPressed]}
              >
                <Text style={styles.rowIcon}>{done ? '✅' : isLast ? '▶️' : item.type === 'youtube' ? '📺' : '🎧'}</Text>
                <View style={styles.flex}>
                  <Text style={styles.rowTitle}>{item.title}</Text>
                  {item.duration ? <Text style={styles.rowSub}>{item.duration}</Text> : null}
                </View>
              </Pressable>
            );
          }}
        />
      </View>
    );
  } else if (screen.name === 'home') {
    body = (
      <View key="home" style={[styles.flex, styles.home]}>
        <Text style={styles.appTitle}>Mesedoboz</Text>
        {offline ? <OfflineBanner /> : null}
        <FlatList
          key="collections"
          data={catalog.collections}
          keyExtractor={(c) => c.id}
          numColumns={2}
          columnWrapperStyle={styles.gridRow}
          contentContainerStyle={styles.listPad}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor="#fff" />}
          renderItem={({ item: c }) => (
            <Pressable
              onPress={() => setScreen({ name: 'collection', collectionId: c.id })}
              style={({ pressed }) => [styles.tile, { backgroundColor: c.color ?? '#6C5CE7' }, pressed && styles.tilePressed]}
            >
              {c.cover ? (
                <Image source={{ uri: c.cover }} style={styles.tileImg} contentFit="cover" />
              ) : (
                <View style={[styles.tileImg, styles.tilePlaceholder]}>
                  <Text style={styles.tileEmoji}>🎵</Text>
                </View>
              )}
              <Text style={styles.tileTitle} numberOfLines={2}>
                {c.title}
              </Text>
              {c.subtitle ? (
                <Text style={styles.tileSub} numberOfLines={1}>
                  {c.subtitle}
                </Text>
              ) : null}
            </Pressable>
          )}
        />
      </View>
    );
  }

  return (
    <SafeAreaProvider>
      <SafeAreaView style={[styles.flex, styles.safe]} edges={['top', 'bottom', 'left', 'right']}>
        {body}
      </SafeAreaView>
      <StatusBar style="light" />
    </SafeAreaProvider>
  );
}

function OfflineBanner() {
  return (
    <View style={styles.banner}>
      <Text style={styles.bannerText}>📡  Most nincs internet – a mesékhez net kell</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: { marginHorizontal: 16, marginTop: 8, padding: 12, borderRadius: 14, backgroundColor: 'rgba(0,0,0,0.35)' },
  bannerText: { color: '#fff', fontSize: 16, fontWeight: '700', textAlign: 'center' },
  flex: { flex: 1 },
  safe: { backgroundColor: '#1E1B4B' },
  home: { backgroundColor: '#1E1B4B' },
  appTitle: { color: '#FFD166', fontSize: 40, fontWeight: '900', textAlign: 'center', marginTop: 12 },
  listPad: { padding: 16, gap: 14 },
  gridRow: { gap: 14 },
  tile: { flex: 1, maxWidth: '50%', borderRadius: 24, padding: 10, gap: 6 },
  tilePressed: { transform: [{ scale: 0.97 }] },
  tileImg: { width: '100%', aspectRatio: 0.72, borderRadius: 14 },
  tilePlaceholder: { backgroundColor: 'rgba(255,255,255,0.2)', alignItems: 'center', justifyContent: 'center' },
  tileEmoji: { fontSize: 64 },
  tileTitle: { color: '#fff', fontSize: 22, fontWeight: '900' },
  tileSub: { color: 'rgba(255,255,255,0.85)', fontSize: 14 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, paddingBottom: 4 },
  headerTitle: { flex: 1, color: '#fff', fontSize: 30, fontWeight: '900' },
  backBtn: { backgroundColor: 'rgba(255,255,255,0.25)', paddingVertical: 12, paddingHorizontal: 16, borderRadius: 16 },
  backText: { color: '#fff', fontSize: 20, fontWeight: '800' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: 'rgba(255,255,255,0.18)',
    borderRadius: 20,
    padding: 18,
  },
  rowLast: { backgroundColor: 'rgba(255,255,255,0.38)' },
  rowPressed: { backgroundColor: 'rgba(255,255,255,0.5)' },
  rowIcon: { fontSize: 30 },
  rowTitle: { color: '#fff', fontSize: 24, fontWeight: '800' },
  rowSub: { color: 'rgba(255,255,255,0.85)', fontSize: 15 },
});
