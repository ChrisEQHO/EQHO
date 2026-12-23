import { describe, expect, it } from 'vitest'
import { qaByteRange, qaFixtureManifest, qaFixtureWav } from './qa-fixture'

describe('guarded QA synthetic media', () => {
  it('returns only synthetic IDs and playable PCM data matching advertised duration', () => {
    const manifest = qaFixtureManifest()
    expect(manifest.playlists).toHaveLength(2)
    for (const track of manifest.playlists.flatMap(p => p.tracks)) {
      expect(track.id).toMatch(/^qa-/)
      const wav = qaFixtureWav(track.id)!
      expect(String.fromCharCode(...wav.slice(0,4))).toBe('RIFF')
      expect(String.fromCharCode(...wav.slice(8,12))).toBe('WAVE')
      expect(wav.length).toBe(44+8000*2*track.durationSeconds)
    }
  })
  it('rejects unknown track ids and supports open, suffix and bounded ranges', () => {
    expect(qaFixtureWav('not-a-qa-track')).toBeNull()
    expect(qaByteRange('bytes=0-99',1000)).toEqual({start:0,end:99})
    expect(qaByteRange('bytes=990-',1000)).toEqual({start:990,end:999})
    expect(qaByteRange('bytes=-5',1000)).toEqual({start:995,end:999})
    expect(qaByteRange('bytes=1000-',1000)).toBeNull()
    expect(qaByteRange('bytes=0-2,4-8',1000)).toBeNull()
  })
})
