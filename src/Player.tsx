import { useMemo, useRef } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { WebView, WebViewMessageEvent } from 'react-native-webview';
import type { ShouldStartLoadRequest } from 'react-native-webview/lib/WebViewTypes';
import { Collection, Item, hostAllowed, playTarget } from './catalog';

// Runs inside the embedded page (top frame). Reports media events to the app
// and neutralises every link / popup so the child cannot browse away.
const INJECT = `
(function () {
  function post(type) {
    try { window.ReactNativeWebView.postMessage(JSON.stringify({ type: type })); } catch (e) {}
  }
  function isMedia(t) { return t && (t.tagName === 'VIDEO' || t.tagName === 'AUDIO'); }
  ['ended', 'play', 'pause'].forEach(function (ev) {
    document.addEventListener(ev, function (e) { if (isMedia(e.target)) post(ev); }, true);
  });
  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest ? e.target.closest('a') : null;
    if (a) { e.preventDefault(); e.stopPropagation(); }
  }, true);
  window.open = function () { return null; };
  var css = 'a{pointer-events:none!important;color:inherit!important;text-decoration:none!important}' +
            '.open-embed-title p:first-child{display:none!important}';
  function addStyle() {
    var s = document.createElement('style'); s.textContent = css;
    (document.head || document.documentElement).appendChild(s);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', addStyle); else addStyle();
})();
true;
`;

type Props = {
  collection: Collection;
  item: Item;
  onBack: () => void;
  onPrev?: () => void;
  onNext?: () => void;
  onEnded: () => void;
};

export function Player({ collection, item, onBack, onPrev, onNext, onEnded }: Props) {
  const target = useMemo(() => playTarget(item), [item]);
  const color = collection.color ?? '#6C5CE7';
  const isVideo = item.type === 'youtube';
  const endedRef = useRef(onEnded);
  endedRef.current = onEnded;

  const onShouldStart = (req: ShouldStartLoadRequest) => {
    if (!target) return false;
    if (req.isTopFrame) {
      // The top frame may only ever show the item's own embed page.
      return req.url === target.url || req.url.startsWith('about:');
    }
    return hostAllowed(req.url, target.allowedHosts);
  };

  const onMessage = (e: WebViewMessageEvent) => {
    try {
      const msg = JSON.parse(e.nativeEvent.data);
      if (msg.type === 'ended') endedRef.current();
    } catch {}
  };

  return (
    <View style={[styles.root, { backgroundColor: color }]}>
      <View style={styles.topBar}>
        <BigButton label="‹ Vissza" onPress={onBack} />
        <Text style={styles.collTitle} numberOfLines={1}>
          {collection.title}
        </Text>
      </View>

      {!isVideo && (item.cover ?? collection.cover) ? (
        <Image source={{ uri: item.cover ?? collection.cover }} style={styles.cover} contentFit="cover" />
      ) : null}

      <Text style={styles.title}>{item.title}</Text>

      <View style={[styles.webWrap, isVideo ? styles.webVideo : styles.webAudio]}>
        {target ? (
          <WebView
            key={item.id}
            source={{ uri: target.url }}
            originWhitelist={['https://*', 'about:*']}
            onShouldStartLoadWithRequest={onShouldStart}
            onOpenWindow={() => {}}
            setSupportMultipleWindows={false}
            allowsInlineMediaPlayback
            mediaPlaybackRequiresUserAction={false}
            allowsAirPlayForMediaPlayback={false}
            allowsPictureInPictureMediaPlayback={false}
            allowsLinkPreview={false}
            allowsBackForwardNavigationGestures={false}
            injectedJavaScriptBeforeContentLoaded={INJECT}
            onMessage={onMessage}
            bounces={false}
            scrollEnabled={false}
            style={styles.web}
          />
        ) : (
          <Text style={styles.err}>Ez a tartalom nem játszható le.</Text>
        )}
      </View>

      <View style={styles.navRow}>
        <BigButton label="⏮  Előző" onPress={onPrev} disabled={!onPrev} />
        <BigButton label="Következő  ⏭" onPress={onNext} disabled={!onNext} />
      </View>
    </View>
  );
}

function BigButton({ label, onPress, disabled }: { label: string; onPress?: () => void; disabled?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [styles.btn, disabled && styles.btnDisabled, pressed && styles.btnPressed]}
    >
      <Text style={styles.btnText}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, padding: 16, gap: 14 },
  topBar: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  collTitle: { flex: 1, color: '#fff', fontSize: 22, fontWeight: '800' },
  cover: { width: '70%', aspectRatio: 1, alignSelf: 'center', borderRadius: 28 },
  title: { color: '#fff', fontSize: 30, fontWeight: '900', textAlign: 'center' },
  webWrap: { borderRadius: 20, overflow: 'hidden', backgroundColor: '#000' },
  webAudio: { height: 190 },
  webVideo: { width: '100%', aspectRatio: 16 / 9 },
  web: { flex: 1, backgroundColor: '#000' },
  err: { color: '#fff', padding: 20, fontSize: 18 },
  navRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, marginTop: 'auto' },
  btn: {
    backgroundColor: 'rgba(255,255,255,0.25)',
    paddingVertical: 14,
    paddingHorizontal: 18,
    borderRadius: 18,
  },
  btnDisabled: { opacity: 0.35 },
  btnPressed: { backgroundColor: 'rgba(255,255,255,0.45)' },
  btnText: { color: '#fff', fontSize: 20, fontWeight: '800' },
});
