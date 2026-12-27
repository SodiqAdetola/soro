// Microphone permission (T117; FR-024, FR-025; plan Principle IX "the microphone only when
// speaking"). Asked for only when a speaking exercise is about to start, after the learner has
// given consent. A denied or revoked permission makes speech checking unavailable.
import { getRecordingPermissionsAsync, requestRecordingPermissionsAsync } from 'expo-audio';

export type MicrophonePermission = { granted: boolean; canAskAgain: boolean };

export type Microphone = {
  /** The current permission, without prompting. */
  get(): Promise<MicrophonePermission>;
  /** Shows the system prompt when the platform still allows it. */
  request(): Promise<MicrophonePermission>;
};

const read = (r: { granted: boolean; canAskAgain: boolean }): MicrophonePermission => ({
  granted: r.granted,
  canAskAgain: r.canAskAgain,
});

export const deviceMicrophone: Microphone = {
  get: async () => read(await getRecordingPermissionsAsync()),
  request: async () => read(await requestRecordingPermissionsAsync()),
};
