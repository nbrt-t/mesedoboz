import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, LayoutChangeEvent, Pressable, StyleSheet, Text, View } from 'react-native';
import { NavaPlayer } from '../modules/nava-player';
import { resolveNavaStream } from './nava';
import type { Collection, Item } from './catalog';

type Props = {
  collection: Collection;
  item: Item;
  onEnded: () => void;
  onNext?: () => void;
  onPrev?: () => void;
  /** Called when native playback fails and the user wants the web player. */
  onFallback: () => void;
};

export const nativeAudioAvailable = NavaPlayer != null;

function fmt(s: number) {
  if (!isFinite(s) || s < 0) s = 0;
  const m = Math.floor(s / 60);
  const ss = Math.floor(s % 60);
  return `${m}:${ss < 10 ? '0' : ''}${ss}`;
}

export function NativeAudio({ collection, item, onEnded, onNext, onPrev, onFallback }: Props) {
  const [state, setState] = useState<'loading' | 'playing' | 'paused' | 'error'>('loading');
  const [error, setError] = useState<string | null>(null);
  const [pos, setPos] = useState(0);
  const [dur, setDur] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [barWidth, setBarWidth] = useState(1);
  const cb = useRef({ onEnded, onNext, onPrev });
  cb.current = { onEnded, onNext, onPrev };

  useEffect(() => {
    const p = NavaPlayer;
    if (!p || item.type !== 'nava-radio' || !item.naId) return;
    let cancelled = false;
    setState('loading');
    setError(null);
    setPos(0);
    setDur(0);

    const subs = [
      p.addListener('onStatus', (e) => !cancelled && setState((s) => (s === 'error' ? s : e.state))),
      p.addListener('onProgress', (e) => {
        if (cancelled) return;
        setPos(e.position);
        if (e.duration > 0) setDur(e.duration);
      }),
      p.addListener('onEnded', () => !cancelled && cb.current.onEnded()),
      p.addListener('onError', (e) => {
        if (cancelled) return;
        setError(e.message);
        setState('error');
      }),
      p.addListener('onRemote', (e) => {
        if (cancelled) return;
        if (e.action === 'next') cb.current.onNext?.();
        else cb.current.onPrev?.();
      }),
    ];

    (async () => {
      try {
        const s = await resolveNavaStream(item.naId!);
        if (cancelled) return;
        await p.load(
          s.url,
          s.certificateUrl,
          s.licenseUrl,
          `${collection.title} – ${item.title}`,
          collection.subtitle ?? 'Mesedoboz',
          item.cover ?? collection.cover ?? null,
        );
      } catch (e) {
        if (cancelled) return;
        setError(String((e as Error)?.message ?? e));
        setState('error');
      }
    })();

    return () => {
      cancelled = true;
      subs.forEach((s) => s.remove());
      p.stop().catch(() => {});
    };
  }, [item.id, attempt]);

  if (state === 'error') {
    return (
      <View style={styles.box}>
        <Text style={styles.emoji}>😕</Text>
        <Text style={styles.title}>Nem sikerült elindítani</Text>
        {__DEV__ && error ? <Text style={styles.small}>{error}</Text> : null}
        <View style={styles.row}>
          <Btn label="Újra" onPress={() => setAttempt((a) => a + 1)} />
          <Btn label="Másik lejátszó" onPress={onFallback} />
        </View>
      </View>
    );
  }

  const seekBy = (d: number) => NavaPlayer?.seekTo(Math.max(0, Math.min(dur || Infinity, pos + d)));
  const onBarPress = (x: number) => {
    if (dur > 0) NavaPlayer?.seekTo((x / barWidth) * dur);
  };
  const progress = dur > 0 ? Math.min(1, pos / dur) : 0;

  return (
    <View style={styles.box}>
      <View style={styles.row}>
        <Btn label="↺ 15" onPress={() => seekBy(-15)} small />
        <Pressable
          onPress={() => (state === 'playing' ? NavaPlayer?.pause() : NavaPlayer?.play())}
          style={({ pressed }) => [styles.playBtn, pressed && styles.pressed]}
          accessibilityLabel={state === 'playing' ? 'Szünet' : 'Lejátszás'}
        >
          {state === 'loading' ? (
            <ActivityIndicator size="large" color="#1E1B4B" />
          ) : (
            <Text style={styles.playIcon}>{state === 'playing' ? '❚❚' : '▶'}</Text>
          )}
        </Pressable>
        <Btn label="15 ↻" onPress={() => seekBy(15)} small />
      </View>

      <Pressable
        onLayout={(e: LayoutChangeEvent) => setBarWidth(Math.max(1, e.nativeEvent.layout.width))}
        onPress={(e) => onBarPress(e.nativeEvent.locationX)}
        style={styles.barHit}
      >
        <View style={styles.bar}>
          <View style={[styles.barFill, { width: `${progress * 100}%` }]} />
        </View>
      </Pressable>
      <View style={styles.times}>
        <Text style={styles.time}>{fmt(pos)}</Text>
        <Text style={styles.time}>{dur > 0 ? fmt(dur) : '–:––'}</Text>
      </View>
    </View>
  );
}

function Btn({ label, onPress, small }: { label: string; onPress: () => void; small?: boolean }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.btn, small && styles.btnSmall, pressed && styles.pressed]}>
      <Text style={styles.btnText}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  box: { flex: 1, justifyContent: 'center', padding: 14, gap: 10, backgroundColor: '#2D2A5A' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 18 },
  playBtn: {
    width: 84,
    height: 84,
    borderRadius: 42,
    backgroundColor: '#FFD166',
    alignItems: 'center',
    justifyContent: 'center',
  },
  playIcon: { fontSize: 36, color: '#1E1B4B', fontWeight: '900' },
  pressed: { opacity: 0.7 },
  btn: { backgroundColor: 'rgba(255,255,255,0.2)', paddingVertical: 12, paddingHorizontal: 16, borderRadius: 16 },
  btnSmall: { paddingHorizontal: 12 },
  btnText: { color: '#fff', fontSize: 18, fontWeight: '800' },
  barHit: { paddingVertical: 10 },
  bar: { height: 10, borderRadius: 5, backgroundColor: 'rgba(255,255,255,0.25)', overflow: 'hidden' },
  barFill: { height: '100%', backgroundColor: '#FFD166' },
  times: { flexDirection: 'row', justifyContent: 'space-between' },
  time: { color: 'rgba(255,255,255,0.85)', fontSize: 14, fontVariant: ['tabular-nums'] },
  emoji: { fontSize: 36, textAlign: 'center' },
  title: { color: '#fff', fontSize: 20, fontWeight: '900', textAlign: 'center' },
  small: { color: 'rgba(255,255,255,0.7)', fontSize: 12, textAlign: 'center' },
});
