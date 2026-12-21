import { Injectable } from '@angular/core';
import { DB_NAME, DB_VERSION, StoreName, upgradeDatabase } from './db-schema';

export function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error('IndexedDB request failed'));
  });
}

@Injectable({ providedIn: 'root' })
export class DatabaseService {
  private dbPromise: Promise<IDBDatabase> | null = null;
  private activeDb: IDBDatabase | null = null;

  open(): Promise<IDBDatabase> {
    if (this.dbPromise) {
      return this.dbPromise;
    }

    if (typeof indexedDB === 'undefined') {
      return Promise.reject(new Error('IndexedDB is not available in this environment.'));
    }

    this.dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      let settled = false;
      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = (event) => {
        try {
          upgradeDatabase(request.result, event.oldVersion);
        } catch (error) {
          request.transaction?.abort();
          if (!settled) {
            settled = true;
            this.dbPromise = null;
            reject(error);
          }
        }
      };

      request.onsuccess = () => {
        const db = request.result;
        if (settled) {
          db.close();
          return;
        }
        settled = true;
        this.activeDb = db;

        db.onversionchange = () => {
          this.resetConnection(db);
        };
        db.onclose = () => {
          if (this.activeDb === db) {
            this.activeDb = null;
            this.dbPromise = null;
          }
        };

        resolve(db);
      };

      request.onerror = () => {
        if (!settled) {
          settled = true;
          this.dbPromise = null;
          reject(request.error ?? new Error(`Failed to open IndexedDB "${DB_NAME}".`));
        }
      };

      request.onblocked = () => {
        if (!settled) {
          settled = true;
          this.dbPromise = null;
          reject(
            new Error(
              `Opening IndexedDB "${DB_NAME}" is blocked by another open connection.`,
            ),
          );
        }
      };
    });

    return this.dbPromise;
  }

  close(): void {
    if (this.activeDb) {
      this.resetConnection(this.activeDb);
      return;
    }
    this.dbPromise = null;
  }

  /**
   * Executes an IndexedDB transaction across one or more object stores.
   *
   * Resolves ONLY after `transaction.oncomplete` fires so callers are guaranteed
   * that all writes have been durably committed. Callers MUST NOT await unrelated
   * external asynchronous work inside `operation`, because IndexedDB transactions
   * auto-commit once no requests remain active.
   */
  async runTransaction<T>(
    storeNames: StoreName | readonly StoreName[],
    mode: IDBTransactionMode,
    operation: (tx: IDBTransaction) => T | Promise<T>,
  ): Promise<T> {
    const db = await this.open();

    return new Promise<T>((resolve, reject) => {
      const names = Array.isArray(storeNames) ? [...storeNames] : storeNames;
      const tx = db.transaction(names, mode);

      let result!: T;
      let failure: unknown;
      let hasFailure = false;
      let settled = false;
      let operationPromise: Promise<void> | null = null;

      const recordFailure = (error: unknown): void => {
        if (!hasFailure) {
          hasFailure = true;
          failure = error;
        }
        try {
          tx.abort();
        } catch {
          // Transaction may already be finishing or aborted.
        }
      };

      tx.oncomplete = () => {
        if (settled) {
          return;
        }
        const finalize = (): void => {
          if (settled) {
            return;
          }
          settled = true;
          if (hasFailure) {
            reject(failure);
          } else {
            resolve(result);
          }
        };

        if (operationPromise) {
          operationPromise.then(finalize, finalize);
        } else {
          finalize();
        }
      };

      tx.onerror = () => {
        if (!hasFailure) {
          hasFailure = true;
          failure = tx.error ?? new Error('IndexedDB transaction failed.');
        }
      };

      tx.onabort = () => {
        if (settled) {
          return;
        }
        const finalize = (): void => {
          if (settled) {
            return;
          }
          settled = true;
          reject(
            hasFailure
              ? failure
              : (tx.error ?? new DOMException('Transaction aborted', 'AbortError')),
          );
        };

        if (operationPromise) {
          operationPromise.then(finalize, finalize);
        } else {
          finalize();
        }
      };

      try {
        const output = operation(tx);
        if (output instanceof Promise) {
          operationPromise = output.then(
            (value) => {
              result = value;
            },
            (error: unknown) => {
              recordFailure(error);
            },
          );
        } else {
          result = output;
        }
      } catch (error) {
        recordFailure(error);
      }
    });
  }

  getAll<T>(storeName: StoreName): Promise<T[]> {
    return this.runTransaction(storeName, 'readonly', (tx) =>
      requestToPromise(tx.objectStore(storeName).getAll() as IDBRequest<T[]>),
    );
  }

  getById<T>(storeName: StoreName, id: IDBValidKey): Promise<T | undefined> {
    return this.runTransaction(storeName, 'readonly', (tx) =>
      requestToPromise(tx.objectStore(storeName).get(id) as IDBRequest<T | undefined>),
    );
  }

  getAllByIndex<T>(
    storeName: StoreName,
    indexName: string,
    query: IDBValidKey | IDBKeyRange,
  ): Promise<T[]> {
    return this.runTransaction(storeName, 'readonly', (tx) =>
      requestToPromise(
        tx.objectStore(storeName).index(indexName).getAll(query) as IDBRequest<T[]>,
      ),
    );
  }

  getOneByIndex<T>(
    storeName: StoreName,
    indexName: string,
    query: IDBValidKey | IDBKeyRange,
  ): Promise<T | undefined> {
    return this.runTransaction(storeName, 'readonly', (tx) =>
      requestToPromise(
        tx.objectStore(storeName).index(indexName).get(query) as IDBRequest<T | undefined>,
      ),
    );
  }

  countByIndex(
    storeName: StoreName,
    indexName: string,
    query: IDBValidKey | IDBKeyRange,
  ): Promise<number> {
    return this.runTransaction(storeName, 'readonly', (tx) =>
      requestToPromise(tx.objectStore(storeName).index(indexName).count(query)),
    );
  }

  add<T>(storeName: StoreName, value: T): Promise<void> {
    return this.runTransaction(storeName, 'readwrite', (tx) => {
      tx.objectStore(storeName).add(value);
    });
  }

  put<T>(storeName: StoreName, value: T): Promise<void> {
    return this.runTransaction(storeName, 'readwrite', (tx) => {
      tx.objectStore(storeName).put(value);
    });
  }

  delete(storeName: StoreName, id: IDBValidKey): Promise<void> {
    return this.runTransaction(storeName, 'readwrite', (tx) => {
      tx.objectStore(storeName).delete(id);
    });
  }

  clear(storeName: StoreName): Promise<void> {
    return this.runTransaction(storeName, 'readwrite', (tx) => {
      tx.objectStore(storeName).clear();
    });
  }

  private resetConnection(db: IDBDatabase): void {
    db.onversionchange = null;
    db.onclose = null;
    db.close();
    if (this.activeDb === db) {
      this.activeDb = null;
      this.dbPromise = null;
    }
  }
}
