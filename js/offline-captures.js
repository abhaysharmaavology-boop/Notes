const DATABASE_NAME = "my-notes-offline-captures";
const DATABASE_VERSION = 1;
const STORE_NAME = "captures";

function openDatabase() {
  if (!globalThis.indexedDB) {
    return Promise.reject(new Error("This browser does not support offline capture storage."));
  }

  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);

    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        const store = database.createObjectStore(STORE_NAME, {
          keyPath: ["userId", "id"],
        });
        store.createIndex("userId", "userId");
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error || new Error("Could not open offline capture storage."));
    request.onblocked = () =>
      reject(new Error("Offline capture storage is busy in another tab. Close other app tabs and retry."));
  });
}

function validateUserId(userId) {
  if (typeof userId !== "string" || userId.length === 0) {
    throw new Error("Sign in before saving an offline capture.");
  }
}

function runWriteTransaction(userId, operation) {
  validateUserId(userId);

  return openDatabase().then(
    (database) =>
      new Promise((resolve, reject) => {
        let transaction;

        try {
          transaction = database.transaction(STORE_NAME, "readwrite");
          operation(transaction.objectStore(STORE_NAME));
        } catch (error) {
          database.close();
          reject(error);
          return;
        }

        transaction.oncomplete = () => {
          database.close();
          resolve();
        };
        transaction.onerror = () => {
          database.close();
          reject(transaction.error || new Error("Could not update offline captures."));
        };
        transaction.onabort = () => {
          database.close();
          reject(transaction.error || new Error("Offline capture update was cancelled."));
        };
      }),
  );
}

export async function listOfflineCaptures(userId) {
  validateUserId(userId);
  const database = await openDatabase();

  return new Promise((resolve, reject) => {
    let captures = [];
    const transaction = database.transaction(STORE_NAME, "readonly");
    const request = transaction
      .objectStore(STORE_NAME)
      .index("userId")
      .getAll(userId);

    request.onsuccess = () => {
      captures = request.result;
    };
    transaction.oncomplete = () => {
      database.close();
      captures.sort((left, right) => left.createdAt.localeCompare(right.createdAt));
      resolve(captures);
    };
    transaction.onerror = () => {
      database.close();
      reject(transaction.error || new Error("Could not read offline captures."));
    };
    transaction.onabort = () => {
      database.close();
      reject(transaction.error || new Error("Could not read offline captures."));
    };
  });
}

export async function saveOfflineCapture(userId, text) {
  validateUserId(userId);
  if (typeof text !== "string" || text.trim().length === 0) {
    throw new Error("Enter a thought before saving.");
  }
  if (typeof globalThis.crypto?.randomUUID !== "function") {
    throw new Error("Secure offline capture IDs are not available in this browser.");
  }

  const capture = {
    userId,
    id: crypto.randomUUID(),
    text: text.trim(),
    createdAt: new Date().toISOString(),
  };

  await runWriteTransaction(userId, (store) => store.add(capture));
  return capture;
}

export function deleteOfflineCapture(userId, captureId) {
  validateUserId(userId);
  if (typeof captureId !== "string" || captureId.length === 0) {
    throw new Error("The offline capture ID is invalid.");
  }

  return runWriteTransaction(userId, (store) => store.delete([userId, captureId]));
}
