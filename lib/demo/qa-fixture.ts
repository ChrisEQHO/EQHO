// Synthetic test-only music. No customer files, storage credentials or external URLs.
const sampleRate = 8000
const fixtures = [
  { id: 'qa-p1', name: 'QA Training A', tracks: [
    { id: 'qa-a1', name: 'QA Routine A1', durationSeconds: 6, hz: 330 },
    { id: 'qa-a2', name: 'QA Routine A2', durationSeconds: 8, hz: 440 },
    { id: 'qa-a3', name: 'QA Routine A3', durationSeconds: 10, hz: 550 },
  ] },
  { id: 'qa-p2', name: 'QA Training B', tracks: [
    { id: 'qa-b1', name: 'QA Routine B1', durationSeconds: 7, hz: 300 },
    { id: 'qa-b2', name: 'QA Routine B2', durationSeconds: 9, hz: 400 },
  ] },
]
export const qaFixtureManifest = () => ({
  enabled: true,
  playlists: fixtures.map(({id, name, tracks}) => ({
    id, name, tracks: tracks.map(({id, name, durationSeconds}) => ({id, name, durationSeconds})),
  })),
})
export function qaFixtureWav(trackId: string){
  const track = fixtures.flatMap(p => p.tracks).find(t => t.id === trackId)
  if (!track) return null
  const count = Math.floor(sampleRate * track.durationSeconds)
  const buf = new ArrayBuffer(44 + count * 2)
  const view = new DataView(buf)
  const bytes = new Uint8Array(buf)
  const text = (offset: number, s: string) => { for (let i = 0; i < s.length; i++) bytes[offset+i] = s.charCodeAt(i) }
  text(0, 'RIFF'); view.setUint32(4, bytes.length - 8, true); text(8, 'WAVE'); text(12, 'fmt ')
  view.setUint32(16,16,true); view.setUint16(20,1,true); view.setUint16(22,1,true)
  view.setUint32(24,sampleRate,true); view.setUint32(28,sampleRate*2,true)
  view.setUint16(32,2,true); view.setUint16(34,16,true); text(36,'data'); view.setUint32(40,count*2,true)
  // Quiet, original test tone with a gentle periodic pulse and click-free fade.
  for (let i=0;i<count;i++) {
    const t = i/sampleRate
    const fade = Math.max(0, Math.min(1,t*20,(track.durationSeconds-t)*20))
    view.setInt16(44+i*2,Math.round(2200*fade*(0.55+0.45*Math.sin(2*Math.PI*t))*Math.sin(2*Math.PI*track.hz*t)),true)
  }
  return bytes
}
export function qaByteRange(header: string, size: number): {start:number; end:number} | null {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim())
  if (!m || (!m[1] && !m[2]) || size < 1) return null
  if (!m[1]) {
    const suffix=Number(m[2])
    return Number.isSafeInteger(suffix) && suffix>0 ? {start:Math.max(0,size-suffix),end:size-1} : null
  }
  const start=Number(m[1]); const end=m[2] ? Math.min(Number(m[2]),size-1) : size-1
  return Number.isSafeInteger(start)&&Number.isSafeInteger(end)&&start>=0&&start<size&&end>=start ? {start,end} : null
}
