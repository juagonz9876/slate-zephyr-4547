// Small IndexedDB records on this device:
//   vault     the encrypted data
//   photo     the encrypted background photo, if there is one
//   attempts  how many wrong passcodes were tried, and when
//   open      the key, while "Lock again after" keeps the app unlocked. It can be used here but not copied out as text.
//   welcomed  true once the welcome story was finished or skipped. It is not part of the budget.
//   language  'en' or 'es', once one was chosen. Nothing means English. It belongs to the phone, so a restore or Start over leaves it alone.
//   deviceKey the key itself, only when "No passcode" is chosen
//   backupKey a key that can make backup files but not open them, for short passcodes and "No passcode"

const open = () => new Promise((resolve, reject) => {
  const req = indexedDB.open('budget-app', 1);
  req.onupgradeneeded = () => req.result.createObjectStore('kv');
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});

export async function read(name) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const req = db.transaction('kv').objectStore('kv').get(name);
    req.onsuccess = () => { db.close(); resolve(req.result ?? null); };
    req.onerror = () => { db.close(); reject(req.error); };
  });
}

export const write = (name, value) => writeAll({ [name]: value });

/** Saves several records together: either all of them are saved or none. */
export async function writeAll(records) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('kv', 'readwrite');
    for (const [name, value] of Object.entries(records)) tx.objectStore('kv').put(value, name);
    tx.objectStore('kv').delete('state'); // unencrypted record from the first prototype
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onabort = () => { db.close(); reject(tx.error); };
  });
}
