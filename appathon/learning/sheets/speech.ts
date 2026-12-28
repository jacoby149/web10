/** Reads words aloud with the device's own voice. It cannot make single letter sounds. */

export const canSpeak = () => 'speechSynthesis' in window

function voice(): SpeechSynthesisVoice | null {
  const english = speechSynthesis.getVoices().filter((v) => v.lang.startsWith('en'))
  // On-device voices keep a child's practice off the network.
  return english.find((v) => v.localService && v.default) ?? english.find((v) => v.localService) ?? null
}

export function hush(): void {
  if (canSpeak()) speechSynthesis.cancel()
}

export function say(words: string): void {
  hush()
  const utterance = new SpeechSynthesisUtterance(words)
  utterance.lang = 'en-US'
  utterance.voice = voice()
  utterance.rate = 0.8
  console.log('[sheets] say', { words, voice: utterance.voice?.name ?? 'default' })
  utterance.onerror = (event) => console.error('[sheets] speech failed', event.error)
  speechSynthesis.speak(utterance)
}
