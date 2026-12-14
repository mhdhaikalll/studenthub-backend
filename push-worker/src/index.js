/**
 * StudentHub push relay.
 *
 * Stateless on purpose: the NestJS backend owns the subscriptions and posts
 * them with every payload, so this Worker only signs and fans out. That keeps
 * one source of truth in Postgres and makes the Worker trivial to redeploy.
 *
 * Request:  POST /  { userId, title, body, url?, tag?, subscriptions: [...] }
 *           header `x-push-signature` = HMAC-SHA256(body, PUSH_SECRET) hex
 * Response: 200 { sent, gone[] }  |  401  |  405
 */

const textEncoder = new TextEncoder();

function base64UrlToBytes(value) {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(padded + '='.repeat((4 - (padded.length % 4)) % 4));
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

function bytesToBase64Url(bytes) {
  let raw = '';
  for (const byte of bytes) raw += String.fromCharCode(byte);
  return btoa(raw).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function hmacHex(secret, body) {
  const key = await crypto.subtle.importKey(
    'raw',
    textEncoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign('HMAC', key, textEncoder.encode(body));
  return [...new Uint8Array(signature)]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** VAPID JWT is ES256 over the ES256 keypair derived from the raw private key. */
async function vapidAuthHeader(env, audience) {
  const header = { typ: 'JWT', alg: 'ES256' };
  const payload = {
    aud: audience,
    exp: Math.floor(Date.now() / 1000) + 12 * 60 * 60,
    sub: env.VAPID_SUBJECT,
  };
  const signingInput = `${bytesToBase64Url(
    textEncoder.encode(JSON.stringify(header)),
  )}.${bytesToBase64Url(textEncoder.encode(JSON.stringify(payload)))}`;

  const jwk = {
    kty: 'EC',
    crv: 'P-256',
    d: env.VAPID_PRIVATE_KEY,
    x: env.VAPID_PUBLIC_KEY.slice(0, 43),
    y: env.VAPID_PUBLIC_KEY.slice(43),
  };
  const key = await crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    key,
    textEncoder.encode(signingInput),
  );
  return `vapid t=${signingInput}.${bytesToBase64Url(new Uint8Array(signature))}, k=${env.VAPID_PUBLIC_KEY}`;
}

/** Encrypts the payload per RFC 8291 (aes128gcm). */
async function encryptPayload(subscription, plaintext) {
  const ephemeral = await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveBits'],
  );
  const ephemeralPublic = new Uint8Array(
    await crypto.subtle.exportKey('raw', ephemeral.publicKey),
  );
  const clientPublic = base64UrlToBytes(subscription.p256dh);

  const sharedSecret = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: 'ECDH', public: await crypto.subtle.importKey(
        'raw',
        clientPublic,
        { name: 'ECDH', namedCurve: 'P-256' },
        false,
        [],
      ) },
      ephemeral.privateKey,
      256,
    ),
  );

  const authSecret = base64UrlToBytes(subscription.auth);
  const salt = crypto.getRandomValues(new Uint8Array(16));

  const keyInfo = concat(
    textEncoder.encode('WebPush: info\0'),
    clientPublic,
    ephemeralPublic,
  );
  const ikmKey = await crypto.subtle.importKey(
    'raw',
    sharedSecret,
    'HKDF',
    false,
    ['deriveBits'],
  );
  const ikm = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: 'HKDF', hash: 'SHA-256', salt: authSecret, info: keyInfo },
      ikmKey,
      256,
    ),
  );

  const ikmKey2 = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, [
    'deriveBits',
  ]);
  const cek = new Uint8Array(
    await crypto.subtle.deriveBits(
      {
        name: 'HKDF',
        hash: 'SHA-256',
        salt,
        info: textEncoder.encode('Content-Encoding: aes128gcm\0'),
      },
      ikmKey2,
      128,
    ),
  );
  const nonce = new Uint8Array(
    await crypto.subtle.deriveBits(
      {
        name: 'HKDF',
        hash: 'SHA-256',
        salt,
        info: textEncoder.encode('Content-Encoding: nonce\0'),
      },
      ikmKey2,
      96,
    ),
  );

  const padded = concat(textEncoder.encode(plaintext), new Uint8Array([2]));
  const aesKey = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, [
    'encrypt',
  ]);
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aesKey, padded),
  );

  const recordSize = new Uint8Array(4);
  new DataView(recordSize.buffer).setUint32(0, ciphertext.length + 16);
  return concat(salt, recordSize, new Uint8Array([ephemeralPublic.length]), ephemeralPublic, ciphertext);
}

function concat(...arrays) {
  const total = arrays.reduce((sum, a) => sum + a.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const array of arrays) {
    out.set(array, offset);
    offset += array.length;
  }
  return out;
}

async function sendOne(env, subscription, payload) {
  const audience = new URL(subscription.endpoint).origin;
  const body = await encryptPayload(subscription, JSON.stringify(payload));
  const response = await fetch(subscription.endpoint, {
    method: 'POST',
    headers: {
      Authorization: await vapidAuthHeader(env, audience),
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: '86400',
      Urgency: 'normal',
    },
    body,
  });
  return response.status;
}

export default {
  async fetch(request, env) {
    if (request.method !== 'POST') {
      return new Response('Method Not Allowed', { status: 405 });
    }

    const raw = await request.text();
    const provided = request.headers.get('x-push-signature') ?? '';
    const expected = await hmacHex(env.PUSH_SECRET, raw);
    if (!timingSafeEqual(provided, expected)) {
      return new Response('Unauthorized', { status: 401 });
    }

    const data = JSON.parse(raw);
    const payload = {
      title: data.title,
      body: data.body,
      url: data.url ?? '/notifications',
      tag: data.tag,
    };

    const gone = [];
    let sent = 0;
    for (const subscription of data.subscriptions ?? []) {
      try {
        const status = await sendOne(env, subscription, payload);
        if (status >= 200 && status < 300) sent += 1;
        // 404/410 mean the push service dropped the subscription permanently.
        if (status === 404 || status === 410) gone.push(subscription.endpoint);
      } catch {
        // A single dead endpoint must not fail the batch.
      }
    }

    return Response.json({ sent, gone });
  },
};
