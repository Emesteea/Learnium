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

export async function seedVersion2Database(page, { challenges = [], extras = {} } = {}) {
  await page.goto(APP_PATH);
  await closeAppDatabase(page);
  await page.evaluate(
    async ({ dbName, rows, extra }) => {
      await new Promise((resolve, reject) => {
        const request = indexedDB.deleteDatabase(dbName);
        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error);
        request.onblocked = () => resolve();
      });

      await new Promise((resolve, reject) => {
        const request = indexedDB.open(dbName, 2);
        request.onupgradeneeded = () => {
          const db = request.result;
          const challengesStore = db.createObjectStore("challenges", { keyPath: "challengeId" });
          challengesStore.createIndex("byStatus", "status");
          challengesStore.createIndex("bySystemId", "systemId");
          challengesStore.createIndex("byUpdatedAt", "updatedAt");

          const modules = db.createObjectStore("modules", { keyPath: "systemId" });
          modules.createIndex("byAvailability", "availability");
          db.createObjectStore("settings", { keyPath: "key" });
          db.createObjectStore("syncMeta", { keyPath: "key" });

          const journal = db.createObjectStore("changeJournal", { keyPath: "journalId" });
          journal.createIndex("bySeq", "seq", { unique: true });
          journal.createIndex("byChallengeId", "challengeId");
          journal.createIndex("byRecordedAt", "recordedAt");
          journal.createIndex("byEntity", ["entityType", "entityId"]);

          const tombstones = db.createObjectStore("tombstones", { keyPath: "tombstoneId" });
          tombstones.createIndex("byEntity", ["entityType", "entityId"], { unique: true });
          tombstones.createIndex("byChallengeId", "challengeId");
          tombstones.createIndex("byDeletedAt", "deletedAt");

          for (const storeName of ["chessEntries", "glEntries"]) {
            const store = db.createObjectStore(storeName, { keyPath: "recordId" });
            store.createIndex("byChallengeId", "challengeId");
            store.createIndex("byChallengeKind", ["challengeId", "kind"]);
            store.createIndex("byChallengeUpdated", ["challengeId", "updatedAt"]);
          }
        };
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          const tx = db.transaction(
            ["challenges", "modules", "syncMeta", "changeJournal", "tombstones", "settings"],
            "readwrite",
          );
          const timestamp = "2026-01-01T00:00:00.000Z";
          for (const row of rows) {
            tx.objectStore("challenges").put(row);
          }
          tx.objectStore("modules").put({
            systemId: "chess",
            schemaVersion: 1,
            storeNames: ["chessEntries"],
            availability: "available",
            updatedAt: timestamp,
          });
          tx.objectStore("modules").put({
            systemId: "general-learning",
            schemaVersion: 1,
            storeNames: ["glEntries"],
            availability: "available",
            updatedAt: timestamp,
          });
          tx.objectStore("syncMeta").put({
            key: "deviceId",
            value: "device-v2",
            updatedAt: timestamp,
          });
          tx.objectStore("syncMeta").put({
            key: "databaseSchemaVersion",
            value: 2,
            updatedAt: timestamp,
          });
          tx.objectStore("syncMeta").put({
            key: "journalSeq",
            value: extra.journalSeq ?? 1,
            updatedAt: timestamp,
          });
          tx.objectStore("syncMeta").put({
            key: "createdAt",
            value: timestamp,
            updatedAt: timestamp,
          });
          if (extra.journal) {
            tx.objectStore("changeJournal").put(extra.journal);
          }
          if (extra.tombstone) {
            tx.objectStore("tombstones").put(extra.tombstone);
          }
          if (extra.setting) {
            tx.objectStore("settings").put(extra.setting);
          }
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      });
    },
    { dbName: DB_NAME, rows: challenges, extra: extras },
  );
}

export async function seedVersion3Database(page, { challenges = [], extras = {} } = {}) {
  await seedVersion2Database(page, { challenges, extras });
  await page.evaluate(async (dbName) => {
    await new Promise((resolve, reject) => {
      const request = indexedDB.open(dbName, 3);
      request.onupgradeneeded = () => {};
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        const tx = db.transaction("syncMeta", "readwrite");
        tx.objectStore("syncMeta").put({
          key: "databaseSchemaVersion",
          value: 3,
          updatedAt: "2026-01-01T00:00:00.000Z",
        });
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error);
      };
    });
  }, DB_NAME);
}

export async function importCore(page, path) {
  return page.evaluate(async (modulePath) => {
    return import(modulePath);
  }, path);
}
