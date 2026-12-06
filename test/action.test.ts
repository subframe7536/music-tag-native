import {
  chmodSync,
  closeSync,
  copyFileSync,
  linkSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { describe, it, expect } from 'vitest'

import { __napiBindingTarget, MusicFile } from '../index.js'

import { base } from './const.ts'

const isWasi = __napiBindingTarget !== 'native'

/** Whether a read-only file really rejects writes (not the case for root) */
function readOnlyIsEnforced(path: string): boolean {
  try {
    closeSync(openSync(path, 'r+'))
    return false
  } catch {
    return true
  }
}

describe('MusicFile', () => {
  describe.runIf(isWasi)('path methods in WebAssembly', () => {
    const source = new Uint8Array(readFileSync(join(base, 'mp3.mp3')))
    const wasmError = { code: 'InvalidArg', message: 'This method is invalid in wasm build' }
    const bufferError = { code: 'InvalidArg', message: 'This file was loaded from a buffer' }

    it('rejects loading from a path as an invalid argument', () => {
      expect(() => MusicFile.load(join(base, 'mp3.mp3'))).toThrow(
        expect.objectContaining(wasmError),
      )
      expect(() => MusicFile.loadSync(join(base, 'mp3.mp3'))).toThrow(
        expect.objectContaining(wasmError),
      )
    })

    it('rejects saving to a path as an invalid argument', () => {
      const musicFile = MusicFile.loadSync(source)

      expect(() => musicFile.save('out.mp3')).toThrow(expect.objectContaining(wasmError))
      expect(() => musicFile.saveSync('out.mp3')).toThrow(expect.objectContaining(wasmError))
      expect(() => musicFile.save()).toThrow(expect.objectContaining(bufferError))
      expect(() => musicFile.saveSync()).toThrow(expect.objectContaining(bufferError))
      expect(musicFile.path()).toBeNull()
    })
  })

  describe.skipIf(isWasi)('load', () => {
    it('should load an MP3 file', async () => {
      const path = join(base, 'mp3.mp3')
      const musicFile = await MusicFile.load(path)

      expect(musicFile.tagType).toBeTruthy()
    })

    it('should load a FLAC file', async () => {
      const path = join(base, 'flac.flac')
      const musicFile = await MusicFile.load(path)

      expect(musicFile.tagType).toBeTruthy()
    })

    it('should load an OGG/Opus file', async () => {
      const path = join(base, 'ogg.opus')
      const musicFile = await MusicFile.load(path)

      expect(musicFile.tagType).toBeTruthy()
    })

    it('should load a WAV file', async () => {
      const path = join(base, 'wav.wav')
      const musicFile = await MusicFile.load(path)

      expect(musicFile.tagType).toBeTruthy()
    })

    it('should throw error for non-existent file', async () => {
      await expect(async () => {
        await MusicFile.load('non-existent-file.mp3')
      }).rejects.toThrow()
    })

    it('should throw error for invalid audio file', async () => {
      await expect(async () => {
        await MusicFile.load(__filename) // Try to load the test file itself
      }).rejects.toThrow()
    })

    it('reads the file relative to the working directory at call time', async () => {
      const directory = mkdtempSync(join(tmpdir(), 'music-tag-native-load-chdir-'))
      const first = join(directory, 'first')
      const second = join(directory, 'second')
      mkdirSync(first)
      mkdirSync(second)
      // Same name, different files: only the first one has a title.
      copyFileSync(join(base, 'mp3.mp3'), join(first, 'song.mp3'))
      copyFileSync(join(base, 'mp3-no-tags.mp3'), join(second, 'song.mp3'))
      const cwd = process.cwd()

      try {
        // The worker thread may run after the directory change below. Repeat to
        // make a regression likely to show up.
        for (let i = 0; i < 20; i++) {
          process.chdir(first)
          const pending = MusicFile.load('song.mp3')
          process.chdir(second)
          const musicFile = await pending

          expect(musicFile.title).toBe('Saved Title')
          expect(musicFile.path()).toBe('song.mp3')
        }
      } finally {
        process.chdir(cwd)
        rmSync(directory, { force: true, recursive: true })
      }
    })
  })

  describe.skipIf(isWasi)('loadSync', () => {
    it('should load an MP3 file', () => {
      const path = join(base, 'mp3.mp3')
      const musicFile = MusicFile.loadSync(path)

      expect(musicFile.tagType).toBeTruthy()
    })

    it('should load a FLAC file', () => {
      const path = join(base, 'flac.flac')
      const musicFile = MusicFile.loadSync(path)

      expect(musicFile.tagType).toBeTruthy()
    })

    it('should load an OGG/Opus file', () => {
      const path = join(base, 'ogg.opus')
      const musicFile = MusicFile.loadSync(path)

      expect(musicFile.tagType).toBeTruthy()
    })

    it('should load a WAV file', () => {
      const path = join(base, 'wav.wav')
      const musicFile = MusicFile.loadSync(path)

      expect(musicFile.tagType).toBeTruthy()
    })

    it('should throw error for non-existent file', () => {
      expect(() => {
        MusicFile.loadSync('non-existent-file.mp3')
      }).toThrow()
    })

    it('should throw error for invalid audio file', () => {
      expect(() => {
        MusicFile.loadSync(__filename) // Try to load the test file itself
      }).toThrow()
    })
  })

  describe('loadSync', () => {
    it('should load from buffer', () => {
      const path = join(base, 'mp3.mp3')
      const buffer = readFileSync(path)
      const uint8Array = new Uint8Array(buffer)

      const musicFile = MusicFile.loadSync(uint8Array)

      expect(musicFile.tagType).toBeTruthy()
    })

    it('should throw error for invalid buffer', () => {
      const invalidBuffer = new Uint8Array([1, 2, 3, 4, 5])

      expect(() => {
        MusicFile.loadSync(invalidBuffer)
      }).toThrow()
    })
  })

  describe('save', { concurrent: false }, () => {
    it('should save buffer after loading from buffer', async () => {
      const path = join(base, 'mp3.mp3')
      const buffer = readFileSync(path)
      const uint8Array = new Uint8Array(buffer)

      const musicFile = MusicFile.loadSync(uint8Array)
      musicFile.title = 'New Title'
      const newBuffer = (await musicFile.save(uint8Array)) as Uint8Array

      expect(newBuffer).toBeInstanceOf(Uint8Array)
      expect(newBuffer.length).toBeGreaterThan(0)
    })
  })

  describe('saveSync', { concurrent: false }, () => {
    it('should save buffer after loading from buffer', () => {
      const path = join(base, 'mp3.mp3')
      const buffer = readFileSync(path)
      const uint8Array = new Uint8Array(buffer)

      const musicFile = MusicFile.loadSync(uint8Array)
      musicFile.title = 'New Title'
      const newBuffer = musicFile.saveSync(uint8Array) as Uint8Array

      expect(newBuffer).toBeInstanceOf(Uint8Array)
      expect(newBuffer.length).toBeGreaterThan(0)
    })
  })

  describe.skipIf(isWasi)('savePath', () => {
    it('should save to original path', async () => {
      const sourcePath = join(base, 'mp3.mp3')
      const path = join(tmpdir(), `music-tag-native-save-original-${Date.now()}.mp3`)
      copyFileSync(sourcePath, path)

      try {
        const musicFile = await MusicFile.load(path)
        musicFile.title = 'Saved Title'

        await musicFile.save()

        const verifyMusicFile = await MusicFile.load(path)
        expect(verifyMusicFile.title).toBe('Saved Title')
      } finally {
        rmSync(path, { force: true })
      }
    })

    it('should atomically save when the source path is passed explicitly', async () => {
      const path = join(tmpdir(), `music-tag-native-save-explicit-source-${Date.now()}.mp3`)
      copyFileSync(join(base, 'mp3.mp3'), path)

      try {
        const musicFile = await MusicFile.load(path)
        musicFile.title = 'Explicit source path title'
        await musicFile.save(path)

        expect((await MusicFile.load(path)).title).toBe('Explicit source path title')
      } finally {
        rmSync(path, { force: true })
      }
    })

    it('should save to custom path', async () => {
      const path = join(base, 'mp3.mp3')
      const targetPath = join(tmpdir(), `music-tag-native-save-${Date.now()}.mp3`)
      const musicFile = await MusicFile.load(path)
      musicFile.title = 'Saved Custom Path Title'

      await musicFile.save(targetPath)

      try {
        const newMusicFile = await MusicFile.load(targetPath)
        expect(newMusicFile.title).toBe('Saved Custom Path Title')
      } finally {
        rmSync(targetPath, { force: true })
      }
    })

    it.skipIf(process.platform === 'win32')(
      'preserves symlinks while replacing their target',
      async () => {
        const directory = mkdtempSync(join(tmpdir(), 'music-tag-native-symlink-'))
        const realPath = join(directory, 'real.mp3')
        const linkPath = join(directory, 'alias.mp3')
        copyFileSync(join(base, 'mp3.mp3'), realPath)
        symlinkSync(realPath, linkPath)

        try {
          const musicFile = await MusicFile.load(linkPath)
          musicFile.title = 'Symlink title'
          await musicFile.save(linkPath)

          expect(lstatSync(linkPath).isSymbolicLink()).toBe(true)
          expect((await MusicFile.load(realPath)).title).toBe('Symlink title')
        } finally {
          rmSync(directory, { force: true, recursive: true })
        }
      },
    )

    it('replaces a hard-link directory entry independently', async () => {
      const directory = mkdtempSync(join(tmpdir(), 'music-tag-native-hardlink-'))
      const realPath = join(directory, 'real.mp3')
      const hardLinkPath = join(directory, 'alias.mp3')
      copyFileSync(join(base, 'mp3.mp3'), realPath)
      linkSync(realPath, hardLinkPath)

      try {
        const musicFile = await MusicFile.load(realPath)
        musicFile.title = 'Hard-link title'
        await musicFile.save(hardLinkPath)

        expect((await MusicFile.load(realPath)).title).not.toBe('Hard-link title')
        expect((await MusicFile.load(hardLinkPath)).title).toBe('Hard-link title')
      } finally {
        rmSync(directory, { force: true, recursive: true })
      }
    })

    it.skipIf(process.platform === 'win32')('fails on a symlink loop', async () => {
      const directory = mkdtempSync(join(tmpdir(), 'music-tag-native-symlink-loop-'))
      const sourcePath = join(directory, 'source.mp3')
      copyFileSync(join(base, 'mp3.mp3'), sourcePath)
      symlinkSync('b.mp3', join(directory, 'a.mp3'))
      symlinkSync('a.mp3', join(directory, 'b.mp3'))

      try {
        const musicFile = await MusicFile.load(sourcePath)

        await expect(musicFile.save(join(directory, 'a.mp3'))).rejects.toThrow(
          'Too many levels of symbolic links',
        )
      } finally {
        rmSync(directory, { force: true, recursive: true })
      }
    })

    it.skipIf(process.platform === 'win32')(
      'gives a new destination the permissions of the source',
      async () => {
        const directory = mkdtempSync(join(tmpdir(), 'music-tag-native-new-mode-'))
        const sourcePath = join(directory, 'source.mp3')
        const targetPath = join(directory, 'target.mp3')
        copyFileSync(join(base, 'mp3.mp3'), sourcePath)
        chmodSync(sourcePath, 0o640)

        try {
          const musicFile = await MusicFile.load(sourcePath)
          await musicFile.save(targetPath)

          expect(statSync(targetPath).mode & 0o777).toBe(0o640)
        } finally {
          rmSync(directory, { force: true, recursive: true })
        }
      },
    )

    it('names the destination as passed in save errors', async (context) => {
      const directory = mkdtempSync(join(tmpdir(), 'music-tag-native-error-path-'))
      const sourcePath = join(directory, 'source.mp3')
      const targetPath = join(directory, 'target.mp3')
      copyFileSync(join(base, 'mp3.mp3'), sourcePath)
      copyFileSync(join(base, 'mp3.mp3'), targetPath)
      chmodSync(targetPath, 0o444)
      const cwd = process.cwd()

      try {
        if (!readOnlyIsEnforced(targetPath)) {
          context.skip()
        }

        process.chdir(directory)
        const musicFile = await MusicFile.load('source.mp3')

        await expect(musicFile.save('target.mp3')).rejects.toThrow(
          "Destination file 'target.mp3' is not writable",
        )
      } finally {
        process.chdir(cwd)
        chmodSync(targetPath, 0o644)
        rmSync(directory, { force: true, recursive: true })
      }
    })

    it('saves a relative custom path against the working directory at call time', async () => {
      const directory = mkdtempSync(join(tmpdir(), 'music-tag-native-save-chdir-'))
      const first = join(directory, 'first')
      const second = join(directory, 'second')
      mkdirSync(first)
      mkdirSync(second)
      const sourcePath = join(directory, 'source.mp3')
      copyFileSync(join(base, 'mp3.mp3'), sourcePath)
      const cwd = process.cwd()

      try {
        const musicFile = await MusicFile.load(sourcePath)
        musicFile.title = 'Relative title'

        // The worker thread may run after the directory change below. Repeat to
        // make a regression likely to show up.
        for (let i = 0; i < 20; i++) {
          process.chdir(first)
          const pending = musicFile.save(`out-${i}.mp3`)
          process.chdir(second)
          await pending
        }

        expect(readdirSync(second)).toEqual([])
        expect(readdirSync(first)).toHaveLength(20)
        expect((await MusicFile.load(join(first, 'out-0.mp3'))).title).toBe('Relative title')
      } finally {
        process.chdir(cwd)
        rmSync(directory, { force: true, recursive: true })
      }
    })

    it('saves in place through a temporary file without leaving it behind', async () => {
      const directory = mkdtempSync(join(tmpdir(), 'music-tag-native-in-place-'))
      const path = join(directory, 'source.mp3')
      copyFileSync(join(base, 'mp3.mp3'), path)
      const inodeBefore = statSync(path).ino

      try {
        const musicFile = await MusicFile.load(path)
        musicFile.title = 'In place title'
        await musicFile.save()

        expect((await MusicFile.load(path)).title).toBe('In place title')
        expect(readdirSync(directory)).toEqual(['source.mp3'])
        if (process.platform !== 'win32') {
          // The temporary file is renamed over the original.
          expect(statSync(path).ino).not.toBe(inodeBefore)
        }
      } finally {
        rmSync(directory, { force: true, recursive: true })
      }
    })

    it.skipIf(process.platform === 'win32')(
      'keeps the permissions of an existing destination',
      async () => {
        const directory = mkdtempSync(join(tmpdir(), 'music-tag-native-permissions-'))
        const sourcePath = join(directory, 'source.mp3')
        const targetPath = join(directory, 'target.mp3')
        copyFileSync(join(base, 'mp3.mp3'), sourcePath)
        copyFileSync(join(base, 'mp3.mp3'), targetPath)
        chmodSync(sourcePath, 0o644)
        chmodSync(targetPath, 0o640)

        try {
          const musicFile = await MusicFile.load(sourcePath)
          musicFile.title = 'Permissions title'
          await musicFile.save(targetPath)

          expect(statSync(targetPath).mode & 0o777).toBe(0o640)
          expect((await MusicFile.load(targetPath)).title).toBe('Permissions title')
        } finally {
          rmSync(directory, { force: true, recursive: true })
        }
      },
    )

    it('refuses to replace a read-only destination', async (context) => {
      const directory = mkdtempSync(join(tmpdir(), 'music-tag-native-read-only-'))
      const sourcePath = join(directory, 'source.mp3')
      const targetPath = join(directory, 'target.mp3')
      copyFileSync(join(base, 'mp3.mp3'), sourcePath)
      copyFileSync(join(base, 'mp3.mp3'), targetPath)
      const before = readFileSync(targetPath)
      chmodSync(targetPath, 0o444)

      try {
        if (!readOnlyIsEnforced(targetPath)) {
          context.skip()
        }

        const musicFile = await MusicFile.load(sourcePath)
        musicFile.title = 'Read-only title'

        await expect(musicFile.save(targetPath)).rejects.toThrow('is not writable')
        expect(readFileSync(targetPath).equals(before)).toBe(true)
        expect(readdirSync(directory).sort()).toEqual(['source.mp3', 'target.mp3'])
      } finally {
        chmodSync(targetPath, 0o644)
        rmSync(directory, { force: true, recursive: true })
      }
    })

    it('refuses to save a read-only file in place', async (context) => {
      const directory = mkdtempSync(join(tmpdir(), 'music-tag-native-read-only-in-place-'))
      const path = join(directory, 'source.mp3')
      copyFileSync(join(base, 'mp3.mp3'), path)
      const before = readFileSync(path)
      chmodSync(path, 0o444)

      try {
        if (!readOnlyIsEnforced(path)) {
          context.skip()
        }

        const musicFile = await MusicFile.load(path)
        musicFile.title = 'Read-only title'

        await expect(musicFile.save()).rejects.toThrow('is not writable')
        expect(() => musicFile.saveSync()).toThrow('is not writable')
        expect(readFileSync(path).equals(before)).toBe(true)
        expect(readdirSync(directory)).toEqual(['source.mp3'])
      } finally {
        chmodSync(path, 0o644)
        rmSync(directory, { force: true, recursive: true })
      }
    })

    it('saves from a read-only source', async () => {
      const directory = mkdtempSync(join(tmpdir(), 'music-tag-native-read-only-source-'))
      const sourcePath = join(directory, 'source.mp3')
      const existingPath = join(directory, 'existing.mp3')
      const newPath = join(directory, 'new.mp3')
      copyFileSync(join(base, 'mp3.mp3'), sourcePath)
      copyFileSync(join(base, 'mp3.mp3'), existingPath)
      chmodSync(sourcePath, 0o444)

      try {
        const musicFile = await MusicFile.load(sourcePath)
        musicFile.title = 'Read-only source title'
        await musicFile.save(existingPath)
        await musicFile.save(newPath)

        expect((await MusicFile.load(existingPath)).title).toBe('Read-only source title')
        expect((await MusicFile.load(newPath)).title).toBe('Read-only source title')
        expect(readdirSync(directory).sort()).toEqual(['existing.mp3', 'new.mp3', 'source.mp3'])
      } finally {
        // Windows cannot delete read-only files.
        for (const name of readdirSync(directory)) {
          chmodSync(join(directory, name), 0o644)
        }
        rmSync(directory, { force: true, recursive: true })
      }
    })

    it.skipIf(process.platform === 'win32')(
      'writes the target of a dangling symlink and keeps the link',
      async () => {
        const directory = mkdtempSync(join(tmpdir(), 'music-tag-native-dangling-'))
        const sourcePath = join(directory, 'source.mp3')
        const linkPath = join(directory, 'link.mp3')
        copyFileSync(join(base, 'mp3.mp3'), sourcePath)
        symlinkSync('target.mp3', linkPath)

        try {
          const musicFile = await MusicFile.load(sourcePath)
          musicFile.title = 'Dangling title'
          await musicFile.save(linkPath)

          expect(lstatSync(linkPath).isSymbolicLink()).toBe(true)
          expect((await MusicFile.load(join(directory, 'target.mp3'))).title).toBe('Dangling title')
        } finally {
          rmSync(directory, { force: true, recursive: true })
        }
      },
    )

    it('saves to the loaded file after the working directory changes', async () => {
      const directory = mkdtempSync(join(tmpdir(), 'music-tag-native-chdir-'))
      const first = join(directory, 'first')
      const second = join(directory, 'second')
      mkdirSync(first)
      mkdirSync(second)
      copyFileSync(join(base, 'mp3.mp3'), join(first, 'song.mp3'))
      const cwd = process.cwd()

      try {
        process.chdir(first)
        const musicFile = await MusicFile.load('song.mp3')
        process.chdir(second)

        musicFile.title = 'Chdir title'
        await musicFile.save()

        expect(musicFile.path()).toBe('song.mp3')
        expect((await MusicFile.load(join(first, 'song.mp3'))).title).toBe('Chdir title')
        expect(readdirSync(second)).toEqual([])
      } finally {
        process.chdir(cwd)
        rmSync(directory, { force: true, recursive: true })
      }
    })

    it.skipIf(process.arch === 'arm')(
      'keeps the source unchanged when the destination parent is missing',
      async () => {
        const directory = mkdtempSync(join(tmpdir(), 'music-tag-native-save-failure-'))
        const sourcePath = join(directory, 'source.mp3')
        const targetPath = join(directory, 'missing', 'target.mp3')
        copyFileSync(join(base, 'mp3.mp3'), sourcePath)
        const sourceBefore = readFileSync(sourcePath)

        try {
          const musicFile = await MusicFile.load(sourcePath)
          musicFile.title = 'Should not be written'

          await expect(musicFile.save(targetPath)).rejects.toThrow()
          expect(readFileSync(sourcePath)).toEqual(sourceBefore)
        } finally {
          rmSync(directory, { force: true, recursive: true })
        }
      },
    )
  })

  describe.skipIf(isWasi)('savePathSync', () => {
    it('should save to original path', () => {
      const sourcePath = join(base, 'mp3.mp3')
      const path = join(tmpdir(), `music-tag-native-save-original-${Date.now()}.mp3`)
      copyFileSync(sourcePath, path)

      try {
        const musicFile = MusicFile.loadSync(path)
        musicFile.title = 'Saved Title'

        musicFile.saveSync()

        const verifyMusicFile = MusicFile.loadSync(path)
        expect(verifyMusicFile.title).toBe('Saved Title')
      } finally {
        rmSync(path, { force: true })
      }
    })

    it('should atomically save when the source path is passed explicitly', () => {
      const path = join(tmpdir(), `music-tag-native-save-explicit-source-sync-${Date.now()}.mp3`)
      copyFileSync(join(base, 'mp3.mp3'), path)

      try {
        const musicFile = MusicFile.loadSync(path)
        musicFile.title = 'Explicit source path title'
        musicFile.saveSync(path)

        expect(MusicFile.loadSync(path).title).toBe('Explicit source path title')
      } finally {
        rmSync(path, { force: true })
      }
    })

    it('should save to custom path', () => {
      const path = join(base, 'mp3.mp3')
      const targetPath = join(tmpdir(), `music-tag-native-save-${Date.now()}.mp3`)
      const musicFile = MusicFile.loadSync(path)
      musicFile.title = 'Saved Custom Path Title'

      musicFile.saveSync(targetPath)

      try {
        const newMusicFile = MusicFile.loadSync(targetPath)
        expect(newMusicFile.title).toBe('Saved Custom Path Title')
      } finally {
        rmSync(targetPath, { force: true })
      }
    })

    it('saves in place through a temporary file without leaving it behind', () => {
      const directory = mkdtempSync(join(tmpdir(), 'music-tag-native-in-place-sync-'))
      const path = join(directory, 'source.mp3')
      copyFileSync(join(base, 'mp3.mp3'), path)
      const inodeBefore = statSync(path).ino

      try {
        const musicFile = MusicFile.loadSync(path)
        musicFile.title = 'In place title'
        musicFile.saveSync()

        expect(MusicFile.loadSync(path).title).toBe('In place title')
        expect(readdirSync(directory)).toEqual(['source.mp3'])
        if (process.platform !== 'win32') {
          expect(statSync(path).ino).not.toBe(inodeBefore)
        }
      } finally {
        rmSync(directory, { force: true, recursive: true })
      }
    })

    it.skipIf(process.platform === 'win32')(
      'keeps the permissions of an existing destination',
      () => {
        const directory = mkdtempSync(join(tmpdir(), 'music-tag-native-permissions-sync-'))
        const sourcePath = join(directory, 'source.mp3')
        const targetPath = join(directory, 'target.mp3')
        copyFileSync(join(base, 'mp3.mp3'), sourcePath)
        copyFileSync(join(base, 'mp3.mp3'), targetPath)
        chmodSync(sourcePath, 0o644)
        chmodSync(targetPath, 0o640)

        try {
          const musicFile = MusicFile.loadSync(sourcePath)
          musicFile.title = 'Permissions title'
          musicFile.saveSync(targetPath)

          expect(statSync(targetPath).mode & 0o777).toBe(0o640)
          expect(MusicFile.loadSync(targetPath).title).toBe('Permissions title')
        } finally {
          rmSync(directory, { force: true, recursive: true })
        }
      },
    )

    it('saves to the loaded file after the working directory changes', () => {
      const directory = mkdtempSync(join(tmpdir(), 'music-tag-native-chdir-sync-'))
      const first = join(directory, 'first')
      const second = join(directory, 'second')
      mkdirSync(first)
      mkdirSync(second)
      copyFileSync(join(base, 'mp3.mp3'), join(first, 'song.mp3'))
      const cwd = process.cwd()

      try {
        process.chdir(first)
        const musicFile = MusicFile.loadSync('song.mp3')
        process.chdir(second)

        musicFile.title = 'Chdir title'
        musicFile.saveSync()

        expect(musicFile.path()).toBe('song.mp3')
        expect(MusicFile.loadSync(join(first, 'song.mp3')).title).toBe('Chdir title')
        expect(readdirSync(second)).toEqual([])
      } finally {
        process.chdir(cwd)
        rmSync(directory, { force: true, recursive: true })
      }
    })

    it.skipIf(process.arch === 'arm')(
      'keeps the source unchanged when the destination parent is missing',
      () => {
        const directory = mkdtempSync(join(tmpdir(), 'music-tag-native-save-failure-sync-'))
        const sourcePath = join(directory, 'source.mp3')
        const targetPath = join(directory, 'missing', 'target.mp3')
        copyFileSync(join(base, 'mp3.mp3'), sourcePath)
        const sourceBefore = readFileSync(sourcePath)

        try {
          const musicFile = MusicFile.loadSync(sourcePath)
          musicFile.title = 'Should not be written'

          expect(() => musicFile.saveSync(targetPath)).toThrow()
          expect(readFileSync(sourcePath)).toEqual(sourceBefore)
        } finally {
          rmSync(directory, { force: true, recursive: true })
        }
      },
    )
  })

  describe('Integration tests', () => {
    it('async should load, modify, and save metadata', async () => {
      const path = join(base, 'mp3.mp3')
      const buffer = readFileSync(path)
      const uint8Array = new Uint8Array(buffer)

      const musicFile = MusicFile.loadSync(uint8Array)

      // Modify metadata
      musicFile.title = 'Modified Title'
      musicFile.artist = 'Modified Artist'
      musicFile.year = 2024
      musicFile.genre = 'Test Genre'

      // Verify changes
      expect(musicFile.title).toBe('Modified Title')
      expect(musicFile.artist).toBe('Modified Artist')
      expect(musicFile.year).toBe(2024)
      expect(musicFile.genre).toBe('Test Genre')

      // Save and reload
      const newBuffer = (await musicFile.save(uint8Array)) as Uint8Array

      // Create new tagger and load the modified buffer
      const newMusicFile = MusicFile.loadSync(newBuffer)

      // Verify persisted changes
      expect(newMusicFile.title).toBe('Modified Title')
      expect(newMusicFile.artist).toBe('Modified Artist')
      expect(newMusicFile.year).toBe(2024)
      expect(newMusicFile.genre).toBe('Test Genre')
    })

    it('sync should load, modify, and save metadata', () => {
      const path = join(base, 'mp3.mp3')
      const buffer = readFileSync(path)
      const uint8Array = new Uint8Array(buffer)

      const musicFile = MusicFile.loadSync(uint8Array)

      // Modify metadata
      musicFile.title = 'Modified Title'
      musicFile.artist = 'Modified Artist'
      musicFile.year = 2024
      musicFile.genre = 'Test Genre'

      // Verify changes
      expect(musicFile.title).toBe('Modified Title')
      expect(musicFile.artist).toBe('Modified Artist')
      expect(musicFile.year).toBe(2024)
      expect(musicFile.genre).toBe('Test Genre')

      // Save and reload
      const newBuffer = musicFile.saveSync(uint8Array) as Uint8Array

      // Create new tagger and load the modified buffer
      const newMusicFile = MusicFile.loadSync(newBuffer)

      // Verify persisted changes
      expect(newMusicFile.title).toBe('Modified Title')
      expect(newMusicFile.artist).toBe('Modified Artist')
      expect(newMusicFile.year).toBe(2024)
      expect(newMusicFile.genre).toBe('Test Genre')
    })

    it.skipIf(isWasi)('async should handle multiple file formats', async () => {
      const formats = ['mp3.mp3', 'flac.flac', 'ogg.opus', 'wav.wav']

      for (const file of formats) {
        const path = join(base, file)

        const musicFile = await MusicFile.load(path)
        expect(musicFile.tagType).toBeTruthy()
        expect(musicFile.duration).toBeGreaterThanOrEqual(0)
      }
    })

    it.skipIf(isWasi)('sync should handle multiple file formats', () => {
      const formats = ['mp3.mp3', 'flac.flac', 'ogg.opus', 'wav.wav']

      for (const file of formats) {
        const path = join(base, file)

        const musicFile = MusicFile.loadSync(path)
        expect(musicFile.tagType).toBeTruthy()
        expect(musicFile.duration).toBeGreaterThanOrEqual(0)
      }
    })
  })
})
