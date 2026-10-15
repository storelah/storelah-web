// Jest mock for expo-apple-authentication (03-ARCHITECTURE.md §3). signInAsync resolves a fixed credential; the
// credential state per user lives in a Map.
import { createElement } from "react";
import { View } from "react-native";

export enum AppleAuthenticationScope {
  FULL_NAME = 0,
  EMAIL = 1,
}
export enum AppleAuthenticationCredentialState {
  REVOKED = 0,
  AUTHORIZED = 1,
  NOT_FOUND = 2,
  TRANSFERRED = 3,
}
export enum AppleAuthenticationButtonType {
  SIGN_IN = 0,
  CONTINUE = 1,
  SIGN_UP = 2,
}
export enum AppleAuthenticationButtonStyle {
  WHITE = 0,
  WHITE_OUTLINE = 1,
  BLACK = 2,
}

const credentialStates = new Map<string, AppleAuthenticationCredentialState>();

export const isAvailableAsync = jest.fn(async () => true);
export const signInAsync = jest.fn(async () => {
  credentialStates.set("mock-apple-user", AppleAuthenticationCredentialState.AUTHORIZED);
  return {
    user: "mock-apple-user",
    state: null,
    fullName: null,
    email: null,
    realUserStatus: 1,
    identityToken: "mock-identity-token",
    authorizationCode: "mock-authorization-code",
  };
});
export const signOutAsync = jest.fn(async () => {
  credentialStates.clear();
});
export const getCredentialStateAsync = jest.fn(
  async (user: string) => credentialStates.get(user) ?? AppleAuthenticationCredentialState.NOT_FOUND,
);
export const addRevokeListener = jest.fn(() => ({ remove: jest.fn() }));
export const AppleAuthenticationButton = jest.fn((props: object) => createElement(View, props));

export function __reset() {
  credentialStates.clear();
  [
    isAvailableAsync,
    signInAsync,
    signOutAsync,
    getCredentialStateAsync,
    addRevokeListener,
    AppleAuthenticationButton,
  ].forEach((fn) => fn.mockClear());
}
