import type {
  MetaPicture as MetaPictureInstance,
  MusicFile as RawMusicFileInstance,
} from './index'

export type { MetaPicture as MetaPictureInstance } from './index'

export type MusicFileInstance = Omit<RawMusicFileInstance, 'save' | 'saveSync'> & {
  save: (buffer: Uint8Array) => Promise<Uint8Array>
  saveSync: (buffer: Uint8Array) => Uint8Array
}

export declare const MetaPicture: typeof MetaPictureInstance

export declare const MusicFile: Omit<typeof RawMusicFileInstance, 'load' | 'loadSync'> & {
  load: (buffer: Uint8Array) => Promise<MusicFileInstance>
  loadSync: (buffer: Uint8Array) => MusicFileInstance
}

declare const binding: {
  MetaPicture: typeof MetaPicture
  MusicFile: typeof MusicFile
}

export default binding
