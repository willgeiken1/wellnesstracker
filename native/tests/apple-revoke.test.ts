import { Platform } from 'react-native';
import * as Apple from 'expo-apple-authentication';
import { APPLE_REVOKE_CANCELLED, appleRevokeCode, usesAppleSignIn } from '../src/auth/apple-revoke';
import { deletionCancelled, deletionError } from '../src/features/settings/auth-errors';
import { AccountDeletionCancelled, AccountDeletionFailed } from '../src/auth/sign-out';

jest.mock('expo-apple-authentication', () => ({ isAvailableAsync: jest.fn(async () => true), signInAsync: jest.fn() }));
const os = Platform.OS;
afterEach(() => { Object.defineProperty(Platform, 'OS', { value: os, configurable: true }); jest.clearAllMocks(); });
const on = (value: string) => Object.defineProperty(Platform, 'OS', { value, configurable: true });

test('an account uses Sign in with Apple when either Supabase field says so', () => {
  expect(usesAppleSignIn({ app_metadata: { providers: ['email', 'apple'] }, identities: [] })).toBe(true);
  expect(usesAppleSignIn({ app_metadata: {}, identities: [{ provider: 'apple' } as never] })).toBe(true);
  expect(usesAppleSignIn({ app_metadata: { providers: ['email'] }, identities: [{ provider: 'email' } as never] })).toBe(false);
  expect(usesAppleSignIn(null)).toBe(false);
});

test('on iPhone, Apple\'s sheet gives a fresh code and asks for no name or email', async () => {
  on('ios');
  jest.mocked(Apple.signInAsync).mockResolvedValueOnce({ authorizationCode: 'c.fixture' } as never);
  await expect(appleRevokeCode()).resolves.toBe('c.fixture');
  expect(Apple.signInAsync).toHaveBeenCalledWith({ requestedScopes: [] });
});

test('closing the sheet cancels; anything else just goes without a code', async () => {
  on('ios');
  jest.mocked(Apple.signInAsync).mockRejectedValueOnce(Object.assign(new Error('x'), { code: 'ERR_REQUEST_CANCELED' }));
  await expect(appleRevokeCode()).resolves.toBe(APPLE_REVOKE_CANCELLED);
  jest.mocked(Apple.signInAsync).mockRejectedValueOnce(Object.assign(new Error('x'), { code: 'ERR_REQUEST_FAILED' }));
  await expect(appleRevokeCode()).resolves.toBeNull();
  jest.mocked(Apple.signInAsync).mockResolvedValueOnce({ authorizationCode: null } as never);
  await expect(appleRevokeCode()).resolves.toBeNull();
  jest.mocked(Apple.isAvailableAsync).mockResolvedValueOnce(false);
  await expect(appleRevokeCode()).resolves.toBeNull();
  on('android');
  await expect(appleRevokeCode()).resolves.toBeNull();
  expect(Apple.signInAsync).toHaveBeenCalledTimes(3);
});

test('a cancelled delete says nothing on the settings page, and failures still read as before', () => {
  expect(deletionCancelled(new AccountDeletionCancelled())).toBe(true);
  expect(deletionCancelled(new AccountDeletionFailed())).toBe(false);
  expect(deletionError(new AccountDeletionFailed())).toBe('deleteAccountFailed');
});
