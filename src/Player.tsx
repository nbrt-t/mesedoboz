import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { WebView, WebViewMessageEvent } from 'react-native-webview';
import type { ShouldStartLoadRequest } from 'react-native-webview/lib/WebViewTypes';
import { Collection, Item, hostAllowed, needsNetwork, playTarget } from './catalog';
import { NativeAudio, nativeAudioAvailable } from './NativeAudio';

// Runs inside the embedded page (top frame). Reports media events to the app
// and neutralises every link / popup so the child cannot browse away.
const INJECT = `
(function () {
  function send(o) {
    try { window.ReactNativeWebView.postMessage(JSON.stringify(o)); } catch (e) {}
  }
  function post(type) { send({ type: type }); }
  function log() {
    var a = [];
    for (var i = 0; i < arguments.length; i++) {
      var v = arguments[i];
      try { a.push(typeof v === 'string' ? v : (v && v.message) ? v.message : JSON.stringify(v)); } catch (e) { a.push(String(v)); }
    }
    send({ type: 'log', msg: a.join(' ').slice(0, 800) });
  }
  // Diagnostics: forward console + errors + media events to the app (Metro log).
  ['log', 'warn', 'error'].forEach(function (k) {
    var orig = console[k];
    console[k] = function () { log.apply(null, ['console.' + k].concat([].slice.call(arguments))); try { orig.apply(console, arguments); } catch (e) {} };
  });
  window.addEventListener('error', function (e) { log('window.error', e.message, e.filename, e.lineno); }, true);
  window.addEventListener('unhandledrejection', function (e) { log('unhandledrejection', e.reason); });
  log('eme', 'WebKitMediaKeys=' + (typeof window.WebKitMediaKeys), 'MediaKeys=' + (typeof window.MediaKeys),
      'rMKSA=' + (typeof navigator.requestMediaKeySystemAccess), 'MSE=' + (typeof window.MediaSource), 'MMS=' + (typeof window.ManagedMediaSource));
  function isMedia(t) { return t && (t.tagName === 'VIDEO' || t.tagName === 'AUDIO'); }
  ['ended', 'play', 'pause'].forEach(function (ev) {
    document.addEventListener(ev, function (e) { if (isMedia(e.target)) post(ev); }, true);
  });
  ['play', 'playing', 'pause', 'waiting', 'stalled', 'loadstart', 'loadedmetadata', 'canplay', 'encrypted', 'webkitneedkey', 'error', 'abort', 'emptied'].forEach(function (ev) {
    document.addEventListener(ev, function (e) {
      if (!isMedia(e.target)) return;
      var m = e.target, err = m.error ? (' code=' + m.error.code + ' ' + (m.error.message || '')) : '';
      log('media.' + ev, 'src=' + String(m.currentSrc || m.src).slice(0, 120), 'rs=' + m.readyState, 'ns=' + m.networkState + err);
    }, true);
  });
  // Autoplay: start once as soon as the stream is playable. After the first
  // 'playing' (or a user pause) we never force playback again.
  var started = false;
  function kick(m) {
    if (started || !m || !m.paused) return;
    var p = m.play();
    if (p && p.catch) p.catch(function (err) { log('autoplay.fail', err && err.name, err && err.message); });
  }
  document.addEventListener('playing', function (e) { if (isMedia(e.target)) started = true; }, true);
  document.addEventListener('pause', function (e) { if (isMedia(e.target) && e.target.currentTime > 0) started = true; }, true);
  ['loadedmetadata', 'canplay'].forEach(function (ev) {
    document.addEventListener(ev, function (e) { if (isMedia(e.target)) kick(e.target); }, true);
  });
  // Fallback: the player may wait for a click before it even loads the source.
  var tries = 0, iv = setInterval(function () {
    if (started || ++tries > 40) return clearInterval(iv);
    var m = document.querySelector('video, audio');
    if (m && m.readyState >= 2) return kick(m);
    if (tries === 6) {
      var b = document.querySelector('.vjs-big-play-button, .vjs-play-control, [aria-label="Play"], [title="Play"]');
      if (b) { log('autoplay.click', b.className); b.click(); }
    }
  }, 500);
  var _fetch = window.fetch;
  if (_fetch) window.fetch = function (u, o) {
    return _fetch.apply(this, arguments).then(function (r) { if (!r.ok) log('fetch', r.status, String(u).slice(0, 150)); return r; },
      function (err) { log('fetch.fail', String(u).slice(0, 150), err); throw err; });
  };
  var XO = XMLHttpRequest.prototype.open, XS = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (m, u) { this.__u = u; return XO.apply(this, arguments); };
  XMLHttpRequest.prototype.send = function () {
    var x = this;
    x.addEventListener('loadend', function () { if (x.status >= 400 || x.status === 0) log('xhr', x.status, String(x.__u).slice(0, 150)); });
    return XS.apply(this, arguments);
  };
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
  offline: boolean;
};

export function Player({ collection, item, onBack, onPrev, onNext, onEnded, offline }: Props) {
  const target = useMemo(() => playTarget(item), [item]);
  const color = collection.color ?? '#6C5CE7';
  const isVideo = item.type === 'youtube';
  const endedRef = useRef(onEnded);
  endedRef.current = onEnded;
  const [loadError, setLoadError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [forceWeb, setForceWeb] = useState(false);
  const needsNet = needsNetwork(item);
  // Native AVPlayer for Nemzeti Archívum: not a web view, so Screen Time treats it
  // as part of the allowed app. The embedded web player stays as a fallback
  // (and is what Expo Go uses, where the native module does not exist).
  const useNative = item.type === 'nava-radio' && nativeAudioAvailable && !forceWeb;
  useEffect(() => setForceWeb(false), [item.id]);

  // New item, or the connection came back: try loading again.
  useEffect(() => setLoadError(false), [item.id, offline]);
  const retry = () => {
    setLoadError(false);
    setAttempt((a) => a + 1);
  };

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
      if (__DEV__ && (msg.type === 'log' || msg.type === 'play' || msg.type === 'pause')) console.log('[web]', msg.type, msg.msg ?? '');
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
        {needsNet && offline ? (
          <Notice
            emoji="📡"
            title="Most nincs internet"
            text="Ezt a mesét csak internettel lehet hallgatni. Kapcsold be a Wi-Fit, és magától elindul!"
          />
        ) : useNative ? (
          <NativeAudio
            collection={collection}
            item={item}
            onEnded={onEnded}
            onNext={onNext}
            onPrev={onPrev}
            onFallback={() => setForceWeb(true)}
          />
        ) : loadError ? (
          <Notice emoji="😕" title="Nem sikerült betölteni" text="Lehet, hogy gyenge a net." onRetry={retry} />
        ) : target ? (
          <WebView
            key={`${item.id}-${attempt}-${offline ? 0 : 1}`}
            onError={() => setLoadError(true)}
            onHttpError={(e) => {
              if (e.nativeEvent.statusCode >= 500) setLoadError(true);
            }}
            source={{ uri: target.url }}
            originWhitelist={['https://*', 'about:*']}
            onShouldStartLoadWithRequest={onShouldStart}
            onOpenWindow={() => {}}
            setSupportMultipleWindows={false}
            // The embedded players pick HLS + FairPlay only when they detect Safari;
            // WKWebView's default UA lacks the "Version/… Safari/…" tokens.
            applicationNameForUserAgent="Version/18.0 Mobile/15E148 Safari/604.1"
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

function Notice({ emoji, title, text, onRetry }: { emoji: string; title: string; text: string; onRetry?: () => void }) {
  return (
    <View style={styles.notice}>
      <Text style={styles.noticeEmoji}>{emoji}</Text>
      <Text style={styles.noticeTitle}>{title}</Text>
      <Text style={styles.noticeText}>{text}</Text>
      {onRetry ? <BigButton label="Újra" onPress={onRetry} /> : null}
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
  cover: { height: '38%', aspectRatio: 0.72, alignSelf: 'center', borderRadius: 18 },
  title: { color: '#fff', fontSize: 30, fontWeight: '900', textAlign: 'center' },
  webWrap: { borderRadius: 20, overflow: 'hidden', backgroundColor: '#000' },
  webAudio: { height: 200 },
  webVideo: { width: '100%', aspectRatio: 16 / 9 },
  web: { flex: 1, backgroundColor: '#000' },
  notice: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 14, gap: 6, backgroundColor: '#2D2A5A' },
  noticeEmoji: { fontSize: 40 },
  noticeTitle: { color: '#fff', fontSize: 22, fontWeight: '900', textAlign: 'center' },
  noticeText: { color: 'rgba(255,255,255,0.85)', fontSize: 16, textAlign: 'center' },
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
