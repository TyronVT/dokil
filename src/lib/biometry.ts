import { Platform } from 'react-native';

/**
 * Picks the text for what unlocks the key on this phone: a fingerprint on Android, Face ID on an iPhone.
 * shortcut: iPhones with Touch ID (SE, 8) read "Face ID" too; ask supportedAuthenticationTypesAsync if they matter.
 */
export const bio = <T,>(fingerprint: T, faceId: T): T => (Platform.OS === 'ios' ? faceId : fingerprint);

/** This phone's kind. Android touches by NFC and iPhone by its own distance sensing, so only two of a kind can touch. */
export const phoneKind = Platform.OS === 'ios' ? 'iPhone' : 'Android';
