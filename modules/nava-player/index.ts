import { NativeModule, requireOptionalNativeModule } from 'expo-modules-core';

export type NavaStatus = { state: 'playing' | 'paused' | 'loading' };
export type NavaProgress = { position: number; duration: number };

type Events = {
  onStatus: (e: NavaStatus) => void;
  onProgress: (e: NavaProgress) => void;
  onEnded: () => void;
  onError: (e: { message: string }) => void;
  onRemote: (e: { action: 'next' | 'previous' }) => void;
};

declare class NavaPlayerModule extends NativeModule<Events> {
  load(
    url: string,
    certificateUrl: string,
    licenseUrl: string,
    title: string,
    artist: string,
    artworkUrl: string | null,
  ): Promise<void>;
  play(): Promise<void>;
  pause(): Promise<void>;
  seekTo(seconds: number): Promise<void>;
  stop(): Promise<void>;
}

/** null in Expo Go / web, where the native module is not compiled in. */
export const NavaPlayer = requireOptionalNativeModule<NavaPlayerModule>('NavaPlayer');
