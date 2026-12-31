import { afterEach, expect, it, vi } from 'vitest';
import { reelplexiSigningHeaders } from '@/lib/freshflix/reelplexi-signing.server';
import { requestReelplexi } from '@/lib/freshflix/reelplexi-api.server';

afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); vi.useRealTimers(); });

async function configureKey(name: 'Ed25519' | 'ECDSA') {
  const algorithm = name === 'Ed25519' ? { name } : { name, namedCurve: 'P-256' };
  const pair = await crypto.subtle.generateKey(algorithm, true, ['sign', 'verify']) as CryptoKeyPair;
  const bytes = await crypto.subtle.exportKey('pkcs8', pair.privateKey);
  vi.stubEnv('REELPLEXI_SIGNING_PRIVATE_KEY', `-----BEGIN PRIVATE KEY-----\n${btoa(String.fromCharCode(...new Uint8Array(bytes)))}\n-----END PRIVATE KEY-----`);
  return pair.publicKey;
}

for (const name of ['Ed25519', 'ECDSA'] as const) {
  it(`signs the documented website payload using ${name} and rejects tampered messages`, async () => {
    const publicKey = await configureKey(name);
    vi.useFakeTimers();
    vi.setSystemTime(1_798_695_000_000);
    const headers = await reelplexiSigningHeaders('POST', '/v1/embed/token');
    expect(headers['X-Timestamp']).toBe('1798695000');
    const signature = Uint8Array.from(atob(headers['X-Signature'] ?? ''), char => char.charCodeAt(0));
    const algorithm = name === 'Ed25519' ? { name } : { name, hash: 'SHA-256' };
    const payload = 'POST\n/v1/embed/token\n1798695000\nweb.signer';
    expect(await crypto.subtle.verify(algorithm, publicKey, signature, new TextEncoder().encode(payload))).toBe(true);
    expect(await crypto.subtle.verify(algorithm, publicKey, signature, new TextEncoder().encode(payload.replace('POST', 'GET')))).toBe(false);
  });
}

it('preserves key-only requests only while no signing key is configured', async () => {
  vi.stubEnv('REELPLEXI_SIGNING_PRIVATE_KEY', '');
  expect(await reelplexiSigningHeaders('GET', '/v1/movies')).toEqual({});
});

it('fails before sending credentials if a configured signing key is malformed', async () => {
  vi.stubEnv('REELPLEXI_API_KEY', 'test-credential');
  vi.stubEnv('REELPLEXI_SIGNING_PRIVATE_KEY', 'invalid-private-material');
  const fetch = vi.spyOn(globalThis, 'fetch');
  await expect(requestReelplexi('/v1/movies')).rejects.toThrow('Reelplexi signing key is invalid.');
  expect(fetch).not.toHaveBeenCalled();
});

it('attaches signatures to stream, download, embed and catalog requests without leaking the private key', async () => {
  const publicKey = await configureKey('Ed25519');
  vi.stubEnv('REELPLEXI_API_KEY', 'test-credential');
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ data: [] }));
  for (const [path, method] of [['/v1/movies?page=2', 'GET'], ['/v1/stream/movie/1', 'GET'], ['/v1/download/movie/1', 'GET'], ['/v1/embed/token?content_id=1&content_type=movie', 'POST']] as const) {
    await requestReelplexi(path, method);
    const options = fetch.mock.calls.at(-1)?.[1];
    const headers = new Headers(options?.headers);
    const signature = Uint8Array.from(atob(headers.get('X-Signature') ?? ''), char => char.charCodeAt(0));
    const payload = `${method}\n${new URL(path, 'https://api.reelplexi.com').pathname}\n${headers.get('X-Timestamp')}\nweb.signer`;
    expect(await crypto.subtle.verify('Ed25519', publicKey, signature, new TextEncoder().encode(payload))).toBe(true);
    expect(JSON.stringify(options)).not.toContain('PRIVATE KEY');
    expect(options?.redirect).toBe('error');
  }
});

it('rejects off-provider paths before sending keys', async () => {
  vi.stubEnv('REELPLEXI_API_KEY', 'test-credential');
  const fetch = vi.spyOn(globalThis, 'fetch');
  for (const path of ['https://evil.test/v1/movies', '//evil.test/v1/movies', '/v1/../../private', '/v1/movies#fragment']) {
    await expect(requestReelplexi(path)).rejects.toThrow('Invalid Reelplexi request path.');
  }
  expect(fetch).not.toHaveBeenCalled();
});