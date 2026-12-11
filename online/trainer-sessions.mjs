import {createHash, createPublicKey, randomBytes, verify} from 'node:crypto';
import {TrainerError} from './trainer-errors.mjs';

const legacy = /^[A-Za-z0-9_-]{43}$/;
const browser = /^nd1\.([A-Za-z0-9_-]{22})\.([A-Za-z0-9_-]{43})$/;
const selector = /^[A-Za-z0-9_-]{22}$/;
const oneMinute = 60_000;
const day = 24 * 60 * oneMinute;
const hash = value => createHash('sha256').update(value).digest('hex');
const invalid = () => new TrainerError(401, 'La sesión no es válida o ha caducado.');
const bad = () => new TrainerError(400, 'La prueba de sesión no es válida.');
const conflict = error => [404, 409, 412].includes(Number(error.statusCode ?? error.code));
const pk = id => 'session:' + id;
const browserId = value => 'browser:' + value;
export const validBearer = token => typeof token === 'string' && (legacy.test(token) || browser.test(token));

function publicKey(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{122}$/.test(value)) throw bad();
  try {
    const key = createPublicKey({key: Buffer.from(value, 'base64url'), format: 'der', type: 'spki'});
    if (key.asymmetricKeyType === 'ec' && key.asymmetricKeyDetails.namedCurve === 'prime256v1' &&
      key.export({format: 'der', type: 'spki'}).toString('base64url') === value) return key;
  } catch {}
  throw bad();
}

function correctProof(session, action, id, proof, nonce = '') {
  return typeof proof === 'string' && /^[A-Za-z0-9_-]{86}$/.test(proof) &&
    verify('sha256', Buffer.from(`neggydex:trainer-session:v1:${action}:${id}${nonce ? ':' + nonce : ''}`),
      {key: publicKey(session.publicKey), dsaEncoding: 'ieee-p1363'}, Buffer.from(proof, 'base64url'));
}

export function createTrainerSessions({store, now, sessionMs, accessMs = 15 * oneMinute, browserSessionMs = 30 * day}) {
  const get = id => store.get(id, pk(id));
  const ttl = expiresAt => Math.max(1, Math.ceil((expiresAt - now()) / 1000));
  async function identity(session) {
    if (!session || session.expiresAt <= now()) return null;
    const account = await store.get('account', session.userId);
    if (!account || account.status !== 'active' || account.credentialVersion !== session.version) return null;
    return {account, session};
  }

  function newAccess(id, familyEnd) {
    const time = now();
    const token = `nd1.${id}.${randomBytes(32).toString('base64url')}`;
    const expiresAt = Math.min(familyEnd, time + accessMs);
    return {response: {token, expiresAt, expiresIn: expiresAt - time, sessionId: id},
      record: {digest: hash(token), expiresAt}};
  }

  async function update(id, change) {
    for (let attempt = 0; attempt < 5; attempt++) {
      const verified = await identity(await get(browserId(id)));
      if (!verified) throw invalid();
      const {session} = verified;
      const result = change(session);
      session.ttl = ttl(session.expiresAt);
      try {
        await store.replace(session, {accessCondition: {type: 'IfMatch', condition: session._etag}});
        return result;
      } catch (error) {
        if (!conflict(error)) throw error;
      }
    }
    throw new TrainerError(409, 'La sesión cambió. Vuelve a intentarlo.');
  }

  async function record(token, allowExpiredAccess = false) {
    if (!validBearer(token)) return null;
    const match = browser.exec(token);
    if (!match) return get(hash(token));
    const session = await get(browserId(match[1]));
    const digest = hash(token);
    if (!session?.access?.some(item => item.digest === digest && (allowExpiredAccess || now() < item.expiresAt))) return null;
    return session;
  }

  return {
    checkKey(value) { if (value !== undefined) publicKey(value); },
    async issue(account, key) {
      const base = {type: 'session', userId: account.userId, version: account.credentialVersion,
        createdAt: now(), claimPk: 'username:' + hash(account.username.toLowerCase())};
      if (key === undefined) {
        const token = randomBytes(32).toString('base64url');
        const id = hash(token), expiresAt = now() + sessionMs;
        await store.create({...base, id, pk: pk(id), ttl: ttl(expiresAt), expiresAt});
        return {token, expiresAt};
      }
      publicKey(key);
      const selector = randomBytes(16).toString('base64url');
      const id = browserId(selector), expiresAt = now() + browserSessionMs;
      const {response, record} = newAccess(selector, expiresAt);
      await store.create({...base, id, pk: pk(id), expiresAt, ttl: ttl(expiresAt),
        publicKey: key, access: [record], challenges: []});
      if (!await identity({...base, expiresAt})) {
        await store.delete(id, pk(id));
        throw invalid();
      }
      return response;
    },
    async authenticate(token) { return identity(await record(token)); },
    async battleIdentity(id) { return identity(await get(id)); },
    record,
    async logout(token) {
      const session = await record(token, true);
      return !!session && store.delete(session.id, session.pk);
    },
    async challenge(id) {
      if (typeof id !== 'string' || !selector.test(id)) throw bad();
      return update(id, session => {
        const time = now();
        const outstanding = session.challenges.filter(item => time < item.expiresAt);
        if (outstanding.length >= 16) throw new TrainerError(429, 'Demasiadas renovaciones de sesión.');
        const nonce = randomBytes(24).toString('base64url');
        session.challenges = [...outstanding, {nonce, expiresAt: Math.min(session.expiresAt, time + oneMinute)}];
        return {nonce};
      });
    },
    async renew(id, nonce, proof) {
      if (typeof id !== 'string' || !selector.test(id) || typeof nonce !== 'string' || !/^[A-Za-z0-9_-]{32}$/.test(nonce)) throw bad();
      return update(id, session => {
        if (!correctProof(session, 'renew', id, proof, nonce)) throw invalid();
        const time = now();
        if (!session.challenges.some(item => item.nonce === nonce && time < item.expiresAt)) {
          throw new TrainerError(409, 'El reto de sesión ya no está disponible.');
        }
        const access = session.access.filter(item => time < item.expiresAt);
        if (access.length >= 32) throw new TrainerError(429, 'Demasiadas renovaciones de sesión.');
        const {response, record} = newAccess(id, session.expiresAt);
        session.challenges = session.challenges.filter(item => item.nonce !== nonce && time < item.expiresAt);
        session.access = [...access, record];
        return response;
      });
    },
    async revoke(id, proof) {
      if (typeof id !== 'string' || !selector.test(id)) throw bad();
      const session = await get(browserId(id));
      if (!session) return;
      if (!correctProof(session, 'revoke', id, proof)) throw invalid();
      await store.delete(session.id, session.pk);
    }
  };
}
