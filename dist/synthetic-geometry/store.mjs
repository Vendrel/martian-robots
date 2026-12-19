const DATABASE = 'martian-robots-synthetic-geometry/v1';
const STORE = 'runs';

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' });
    request.onerror = () => reject(request.error || Error('synthetic-geometry-store-open-failed'));
    request.onsuccess = () => resolve(request.result);
  });
}

export class SyntheticGeometryStore {
  async save(run) {
    const database = await openDatabase();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(STORE, 'readwrite');
      transaction.objectStore(STORE).put(run);
      transaction.oncomplete = () => { database.close(); resolve(run); };
      transaction.onerror = () => { database.close(); reject(transaction.error || Error('synthetic-geometry-store-save-failed')); };
    });
  }

  async getAll() {
    const database=await openDatabase();
    return new Promise((resolve,reject)=>{
      const request=database.transaction(STORE,'readonly').objectStore(STORE).getAll();
      request.onsuccess=()=>{database.close();resolve(request.result||[])};
      request.onerror=()=>{database.close();reject(request.error||Error('synthetic-geometry-store-read-failed'))};
    });
  }

  async get(id) {
    const database = await openDatabase();
    return new Promise((resolve, reject) => {
      const request = database.transaction(STORE, 'readonly').objectStore(STORE).get(id);
      request.onsuccess = () => { database.close(); resolve(request.result || null); };
      request.onerror = () => { database.close(); reject(request.error || Error('synthetic-geometry-store-read-failed')); };
    });
  }
}
