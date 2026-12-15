"use client";

export type LocalDraftKind = "registration" | "item-report" | "admin-workspace" | "assistant-chat" | "user-complaint" | "user-claim" | "local-account" | "user-notifications";

export type LocalDraft<T = unknown> = {
  id: string;
  kind: LocalDraftKind;
  payload: T;
  createdAt: string;
  updatedAt: string;
};

const DATABASE_NAME = "foundly-local-v1";
const STORE_NAME = "drafts";
let databasePromise: Promise<IDBDatabase> | null = null;

function openDatabase() {
  if (typeof indexedDB === "undefined") return Promise.reject(new Error("Local storage is unavailable in this browser."));
  if (databasePromise) return databasePromise;
  databasePromise = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: "id" });
        store.createIndex("kind", "kind", { unique: false });
        store.createIndex("updatedAt", "updatedAt", { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Could not open local storage."));
    request.onblocked = () => reject(new Error("Close other Foundly tabs to update local storage."));
  }).catch((error) => {
    databasePromise = null;
    throw error;
  });
  return databasePromise;
}

export async function saveLocalDraft<T>(id: string, kind: LocalDraftKind, payload: T) {
  const db = await openDatabase();
  const previous = await getLocalDraft<T>(id);
  const record: LocalDraft<T> = { id, kind, payload, createdAt: previous?.createdAt ?? new Date().toISOString(), updatedAt: new Date().toISOString() };
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, "readwrite");
    transaction.objectStore(STORE_NAME).put(record);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error("Could not save this local draft."));
    transaction.onabort = () => reject(transaction.error ?? new Error("Local draft save was cancelled."));
  });
  return record;
}

export async function getLocalDraft<T>(id: string): Promise<LocalDraft<T> | null> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, "readonly");
    const request = transaction.objectStore(STORE_NAME).get(id);
    request.onsuccess = () => resolve((request.result as LocalDraft<T> | undefined) ?? null);
    request.onerror = () => reject(request.error ?? new Error("Could not read this local draft."));
  });
}

export async function listLocalDrafts(kind?: LocalDraftKind): Promise<LocalDraft[]> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, "readonly");
    const source = kind ? transaction.objectStore(STORE_NAME).index("kind") : transaction.objectStore(STORE_NAME);
    const request = kind ? source.getAll(IDBKeyRange.only(kind)) : source.getAll();
    request.onsuccess = () => resolve((request.result as LocalDraft[]).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)));
    request.onerror = () => reject(request.error ?? new Error("Could not read local drafts."));
  });
}

export async function deleteLocalDraft(id: string) {
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, "readwrite");
    transaction.objectStore(STORE_NAME).delete(id);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error("Could not remove this local draft."));
    transaction.onabort = () => reject(transaction.error ?? new Error("Local draft removal was cancelled."));
  });
}
