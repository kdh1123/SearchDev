import type { ScanState } from '../types/finding';

const DB_NAME = 'searchdev-captures';
const STORE_NAME = 'sessions';
const DB_VERSION = 1;

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME))
        request.result.createObjectStore(STORE_NAME, { keyPath: 'tabId' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB를 열 수 없습니다.'));
  });
}

export async function loadCaptureSessions(): Promise<ScanState[]> {
  const database = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const request = database.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).getAll();
      request.onsuccess = () => resolve(request.result as ScanState[]);
      request.onerror = () => reject(request.error ?? new Error('저장된 세션을 읽을 수 없습니다.'));
    });
  } finally {
    database.close();
  }
}

export async function saveCaptureSession(state: ScanState): Promise<void> {
  const database = await openDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const request = database
        .transaction(STORE_NAME, 'readwrite')
        .objectStore(STORE_NAME)
        .put(state);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error ?? new Error('세션을 저장할 수 없습니다.'));
    });
  } finally {
    database.close();
  }
}

export async function deleteCaptureSession(tabId: number): Promise<void> {
  const database = await openDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const request = database
        .transaction(STORE_NAME, 'readwrite')
        .objectStore(STORE_NAME)
        .delete(tabId);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error ?? new Error('세션을 삭제할 수 없습니다.'));
    });
  } finally {
    database.close();
  }
}
