/**
 * 서비스 워커가 쓰는 IndexedDB 연결을 한곳에서 관리합니다.
 * 세션 복구 저장소와 검사 기록 저장소가 같은 데이터베이스를 쓰므로 버전과 스키마도 함께 올립니다.
 */
const DB_NAME = 'searchdev-captures';
export const SESSION_STORE = 'sessions';
export const HISTORY_STORE = 'history';
const DB_VERSION = 2;

export function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(SESSION_STORE))
        database.createObjectStore(SESSION_STORE, { keyPath: 'tabId' });
      if (!database.objectStoreNames.contains(HISTORY_STORE)) {
        const store = database.createObjectStore(HISTORY_STORE, { keyPath: 'id' });
        store.createIndex('origin', 'origin');
        store.createIndex('startedAt', 'startedAt');
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB를 열 수 없습니다.'));
  });
}

export function promisify<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('저장소 작업에 실패했습니다.'));
  });
}
