const DB_NAME = 'hilaac_pdf_db_v1';
const STORE_NAME = 'pdfs';
const COVER_STORE_NAME = 'covers';

function openPdfDatabase(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, 2);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
        if (!db.objectStoreNames.contains(COVER_STORE_NAME)) {
          db.createObjectStore(COVER_STORE_NAME);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function savePdfBinary(bookId: string, bytes: Uint8Array): Promise<boolean> {
  const db = await openPdfDatabase();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const copy = new Uint8Array(bytes);
      store.put(copy.buffer, bookId);
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}

export async function loadPdfBinary(bookId: string): Promise<Uint8Array | null> {
  const db = await openPdfDatabase();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(bookId);
      req.onsuccess = () => {
        db.close();
        const result = req.result;
        if (result instanceof ArrayBuffer) {
          resolve(new Uint8Array(result));
        } else if (result instanceof Uint8Array) {
          resolve(new Uint8Array(result));
        } else {
          resolve(null);
        }
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

export async function deletePdfBinary(bookId: string): Promise<void> {
  const db = await openPdfDatabase();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(bookId);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export async function saveBookCover(bookId: string, dataUrl: string): Promise<boolean> {
  const db = await openPdfDatabase();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(COVER_STORE_NAME, 'readwrite');
      tx.objectStore(COVER_STORE_NAME).put(dataUrl, bookId);
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}

export async function loadBookCover(bookId: string): Promise<string | null> {
  const db = await openPdfDatabase();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(COVER_STORE_NAME, 'readonly');
      const req = tx.objectStore(COVER_STORE_NAME).get(bookId);
      req.onsuccess = () => {
        db.close();
        resolve(typeof req.result === 'string' && req.result ? req.result : null);
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

export async function deleteBookCover(bookId: string): Promise<void> {
  const db = await openPdfDatabase();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(COVER_STORE_NAME, 'readwrite');
      tx.objectStore(COVER_STORE_NAME).delete(bookId);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}
