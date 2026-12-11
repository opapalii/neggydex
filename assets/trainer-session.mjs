const current = 'current';
const revokeKey = id => 'revoke:' + id;
const encode = value => btoa(String.fromCharCode(...new Uint8Array(value)))
  .replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');

export async function browserKey() {
  const {privateKey, publicKey} = await crypto.subtle.generateKey({name: 'ECDSA', namedCurve: 'P-256'}, false, ['sign', 'verify']);
  return {privateKey, publicKey: encode(await crypto.subtle.exportKey('spki', publicKey))};
}

export async function proof(privateKey, action, id, nonce) {
  const message = new TextEncoder().encode(`neggydex:trainer-session:v1:${action}:${id}${nonce ? ':' + nonce : ''}`);
  return encode(await crypto.subtle.sign({name: 'ECDSA', hash: 'SHA-256'}, privateKey, message));
}

export function openSessionVault() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('neggydex-trainer-session', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('records');
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('El almacén de sesión está ocupado.'));
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      function tx(mode, work) {
        return new Promise((resolve, reject) => {
          const transaction = db.transaction('records', mode);
          const request = work(transaction.objectStore('records'));
          transaction.oncomplete = () => resolve(request?.result);
          transaction.onabort = () => reject(transaction.error ?? new Error('No se pudo guardar la sesión.'));
        });
      }
      resolve({
        get: () => tx('readonly', store => store.get(current)),
        save: (session, replaces) => tx('readwrite', store => {
          const before = store.get(current);
          before.onsuccess = () => {
            const previous = before.result;
            if (replaces && previous?.id !== replaces) return;
            if (previous?.id && previous.id !== session.id) {
              store.put({id: previous.id, proof: previous.revoke}, revokeKey(previous.id));
            }
            store.put(session, current);
          };
          return before;
        }).then(previous => ({stored: !replaces || previous?.id === replaces, replacedId: previous?.id})),
        remove: (session, revoke = false) => tx('readwrite', store => {
          if (revoke) store.put({id: session.id, proof: session.revoke}, revokeKey(session.id));
          const before = store.get(current);
          before.onsuccess = () => { if (before.result?.id === session.id) store.delete(current); };
        }),
        pending: () => tx('readonly', store => store.getAll(IDBKeyRange.bound('revoke:', 'revoke:\uffff'))),
        done: id => tx('readwrite', store => store.delete(revokeKey(id)))
      });
    };
  });
}
