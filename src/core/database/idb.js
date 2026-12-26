import {
  STORAGE_ERROR_CODES,
  createStorageError,
  storageErrorFromCause,
} from "./storage-errors.js";

export function requestToPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(
        storageErrorFromCause(
          request.error,
          "IndexedDB request failed.",
        ),
      );
  });
}

/**
 * Runs one IndexedDB transaction. `work` must issue follow-up requests from
 * request success callbacks. It must not await non-IndexedDB work.
 *
 * `work(ctx)` may return a value. The returned promise resolves only after
 * the transaction completes.
 */
export function runTransaction(db, storeNames, mode, work) {
  return new Promise((resolve, reject) => {
    let transaction;
    try {
      transaction = db.transaction(storeNames, mode);
    } catch (cause) {
      reject(
        storageErrorFromCause(cause, "Learnium could not start a storage transaction."),
      );
      return;
    }

    let result;
    let workError = null;
    let settled = false;

    const settle = (callback, value) => {
      if (settled) return;
      settled = true;
      callback(value);
    };

    const failWork = (error) => {
      workError =
        error instanceof Error
          ? error
          : createStorageError(
              STORAGE_ERROR_CODES.TRANSACTION,
              "IndexedDB transaction failed.",
            );
      try {
        transaction.abort();
      } catch {
        settle(reject, workError);
      }
    };

    transaction.oncomplete = () => {
      if (workError) {
        settle(reject, workError);
        return;
      }
      settle(resolve, result);
    };

    transaction.onabort = () => {
      settle(
        reject,
        workError ||
          storageErrorFromCause(
            transaction.error,
            "IndexedDB transaction was aborted.",
          ),
      );
    };

    transaction.onerror = () => {
      if (!workError) {
        workError = storageErrorFromCause(
          transaction.error,
          "IndexedDB transaction failed.",
        );
      }
    };

    const ctx = {
      transaction,
      store(name) {
        return transaction.objectStore(name);
      },
      abort(error) {
        failWork(error);
      },
    };

    try {
      work(ctx, {
        succeed(value) {
          result = value;
        },
        fail: failWork,
        request(idbRequest, onSuccess) {
          idbRequest.onsuccess = () => {
            try {
              onSuccess(idbRequest.result);
            } catch (error) {
              failWork(error);
            }
          };
          idbRequest.onerror = () => {
            failWork(
              storageErrorFromCause(idbRequest.error, "IndexedDB request failed."),
            );
          };
        },
      });
    } catch (error) {
      failWork(error);
    }
  });
}
