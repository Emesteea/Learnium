export const APP_PATH = "/Learnium/";
export const DB_NAME = "learnium-local";

async function closeAppDatabase(page) {
  try {
    await page.evaluate(async () => {
      const dbApi = await import("/Learnium/src/core/database/learnium-db.js");
      dbApi.closeLearniumDatabase();
    });
  } catch {
    // The app may not be loaded yet.
  }
}

export async function deleteLearniumDatabase(page) {
  await page.goto(APP_PATH);
  await closeAppDatabase(page);
  await page.evaluate(async (dbName) => {
    const databases = await indexedDB.databases?.();
    if (Array.isArray(databases)) {
      await Promise.all(
        databases
          .filter((entry) => entry.name === dbName)
          .map(
            (entry) =>
              new Promise((resolve, reject) => {
                const request = indexedDB.deleteDatabase(entry.name);
                request.onsuccess = () => resolve();
                request.onerror = () => reject(request.error);
                request.onblocked = () => resolve();
              }),
          ),
      );
      return;
    }

    await new Promise((resolve, reject) => {
      const request = indexedDB.deleteDatabase(dbName);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
      request.onblocked = () => resolve();
    });
  }, DB_NAME);
}

export async function openApp(page) {
  await page.goto(APP_PATH);
  await page.waitForSelector("#platform-root");
}

export async function readDatabaseSnapshot(page) {
  return page.evaluate(async (dbName) => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open(dbName);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });

    const storeNames = [...db.objectStoreNames];
    const snapshot = {
      version: db.version,
      storeNames,
      stores: {},
    };

    await Promise.all(
      storeNames.map(
        (storeName) =>
          new Promise((resolve, reject) => {
            const tx = db.transaction(storeName, "readonly");
            const store = tx.objectStore(storeName);
            const request = store.getAll();
            request.onsuccess = () => {
              snapshot.stores[storeName] = {
                keyPath: store.keyPath,
                indexNames: [...store.indexNames],
                rows: request.result,
              };
              resolve();
            };
            request.onerror = () => reject(request.error);
          }),
      ),
    );

    db.close();
    return snapshot;
  }, DB_NAME);
}

export async function seedVersion1Database(page, challenges) {
  await page.goto(APP_PATH);
  await closeAppDatabase(page);
  await page.evaluate(
    async ({ dbName, rows }) => {
      await new Promise((resolve, reject) => {
        const request = indexedDB.deleteDatabase(dbName);
        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error);
        request.onblocked = () => resolve();
      });

      await new Promise((resolve, reject) => {
        const request = indexedDB.open(dbName, 1);
        request.onupgradeneeded = () => {
          request.result.createObjectStore("challenges", { keyPath: "challengeId" });
        };
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          const tx = db.transaction("challenges", "readwrite");
          const store = tx.objectStore("challenges");
          for (const row of rows) {
            store.put(row);
          }
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      });
    },
    { dbName: DB_NAME, rows: challenges },
  );
}

export async function importCore(page, path) {
  return page.evaluate(async (modulePath) => {
    return import(modulePath);
  }, path);
}
