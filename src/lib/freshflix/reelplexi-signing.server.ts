/** Reelplexi's #hmac documentation actually specifies asymmetric website signing. */
export async function reelplexiSigningHeaders(method: 'GET' | 'POST', pathname: string): Promise<Record<string, string>> {
  const pem = process.env['REELPLEXI_SIGNING_PRIVATE_KEY'];
  // Preserve the owner's approved key-only connection until the public key is registered.
  if (!pem) return {};
  try {
    const normalized = pem.replace(/\\n/g, '\n').trim();
    if (!normalized.startsWith('-----BEGIN PRIVATE KEY-----') || !normalized.endsWith('-----END PRIVATE KEY-----')) {
      throw new Error('Invalid PKCS8 key');
    }
    const encoded = normalized.replace('-----BEGIN PRIVATE KEY-----', '').replace('-----END PRIVATE KEY-----', '').replace(/\s/g, '');
    const bytes = Uint8Array.from(atob(encoded), char => char.charCodeAt(0));
    let key: CryptoKey;
    let algorithm: AlgorithmIdentifier | EcdsaParams = { name: 'Ed25519' };
    try {
      key = await crypto.subtle.importKey('pkcs8', bytes, { name: 'Ed25519' }, false, ['sign']);
    } catch {
      key = await crypto.subtle.importKey('pkcs8', bytes, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
      algorithm = { name: 'ECDSA', hash: 'SHA-256' };
    }
    const timestamp = Math.floor(Date.now() / 1000).toString();
    // PATH means the URL pathname, not the origin or query string.
    const payload = `${method}\n${pathname}\n${timestamp}\nweb.signer`;
    const signature = await crypto.subtle.sign(algorithm, key, new TextEncoder().encode(payload));
    return { 'X-Timestamp': timestamp, 'X-Signature': btoa(String.fromCharCode(...new Uint8Array(signature))) };
  } catch {
    // Never downgrade a configured signing connection or expose private key parse errors.
    throw new Error('Reelplexi signing key is invalid. Check the registered signing key.');
  }
}