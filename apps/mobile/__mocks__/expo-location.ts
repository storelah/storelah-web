// Jest mock for expo-location: foreground permission, one position and a reverse geocode, each settable per test.
export enum PermissionStatus {
  GRANTED = "granted",
  DENIED = "denied",
  UNDETERMINED = "undetermined",
}

export enum Accuracy {
  Lowest = 1,
  Low = 2,
  Balanced = 3,
  High = 4,
  Highest = 5,
  BestForNavigation = 6,
}

type Address = Record<string, string | null>;
type Coords = { latitude: number; longitude: number; accuracy: number | null };

const initial = () => ({
  status: PermissionStatus.UNDETERMINED as PermissionStatus,
  /** What the person answers when asked. */
  answer: PermissionStatus.GRANTED as PermissionStatus,
  coords: { latitude: 3.1789, longitude: 101.7036, accuracy: 12 } as Coords | null,
  addresses: [
    { name: "Taman Tasik Titiwangsa", city: "Kuala Lumpur", district: null, street: null, streetNumber: null },
  ] as Address[] | Error,
});
let state = initial();

const permission = () => ({
  status: state.status,
  granted: state.status === PermissionStatus.GRANTED,
  canAskAgain: true,
  expires: "never",
});

export const getForegroundPermissionsAsync = jest.fn(async () => permission());
export const requestForegroundPermissionsAsync = jest.fn(async () => {
  if (state.status === PermissionStatus.UNDETERMINED) state.status = state.answer;
  return permission();
});
export const getLastKnownPositionAsync = jest.fn(async () => null);
export const getCurrentPositionAsync = jest.fn(async () => {
  if (!state.coords) throw new Error("Location unavailable");
  return {
    coords: { ...state.coords, altitude: null, altitudeAccuracy: null, heading: null, speed: null },
    timestamp: Date.now(),
  };
});
export const reverseGeocodeAsync = jest.fn(async () => {
  if (state.addresses instanceof Error) throw state.addresses;
  return state.addresses;
});

/** Test helpers. */
export const __set = (next: Partial<ReturnType<typeof initial>>) => {
  state = { ...state, ...next };
};
export const __reset = () => {
  state = initial();
  [
    getForegroundPermissionsAsync,
    requestForegroundPermissionsAsync,
    getLastKnownPositionAsync,
    getCurrentPositionAsync,
    reverseGeocodeAsync,
  ].forEach((f) => f.mockClear());
};
