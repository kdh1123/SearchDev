import type { ScanState } from '../types/finding';
import { openDatabase, promisify, SESSION_STORE } from './database';

export async function loadCaptureSessions(): Promise<ScanState[]> {
  const database = await openDatabase();
  try {
    return (await promisify(
      database.transaction(SESSION_STORE, 'readonly').objectStore(SESSION_STORE).getAll(),
    )) as ScanState[];
  } finally {
    database.close();
  }
}

export async function saveCaptureSession(state: ScanState): Promise<void> {
  const database = await openDatabase();
  try {
    await promisify(
      database.transaction(SESSION_STORE, 'readwrite').objectStore(SESSION_STORE).put(state),
    );
  } finally {
    database.close();
  }
}

export async function deleteCaptureSession(tabId: number): Promise<void> {
  const database = await openDatabase();
  try {
    await promisify(
      database.transaction(SESSION_STORE, 'readwrite').objectStore(SESSION_STORE).delete(tabId),
    );
  } finally {
    database.close();
  }
}
