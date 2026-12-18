import { createAudioPlayer, setAudioModeAsync } from 'expo-audio';

// Off in silent and vibrate mode, and never interrupts music.
void setAudioModeAsync({ playsInSilentMode: false, interruptionMode: 'mixWithOthers' });

// Made once at start, so the note lands with the touch.
const players = {
  receive: createAudioPlayer(require('../../assets/sounds/g4.wav')),
  send: createAudioPlayer(require('../../assets/sounds/b4.wav')),
  paid: createAudioPlayer(require('../../assets/sounds/d5.wav')),
  confirm: createAudioPlayer(require('../../assets/sounds/confirm.wav')),
};
players.paid.volume = 0.5;

/** G4 for the receiver and B4 for the sender make a chord across two phones. D5 says the money arrived. Confirm closes the welcome. */
export async function playNote(note: keyof typeof players) {
  const player = players[note];
  player.pause(); // a finished note still wants to play, and seeking would start it even in silent mode
  await player.seekTo(0);
  player.play();
}
