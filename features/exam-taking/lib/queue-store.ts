import type { QueueItem } from "./queue";

/**
 * Offline navbatning saqlanishi: IndexedDB (sahifa yangilansa yoki brauzer yopilsa ham qoladi).
 * IndexedDB yo'q bo'lsa (ba'zi maxfiy rejimlar) — xotirada; bunda yangilashda navbat yo'qolishi
 * mumkin, shuning uchun `persistent` bayrog'i UI'da ogohlantirish uchun beriladi.
 */
export interface QueueStore {
  readonly persistent: boolean;
  put(item: QueueItem): Promise<void>;
  list(attemptId: string): Promise<QueueItem[]>;
  /** Faqat element o'zgarmagan bo'lsa o'chiradi (yuborilayotgan paytda yangi tanlov kelgan bo'lishi mumkin). */
  deleteIfUnchanged(key: string, idempotencyKey: string): Promise<void>;
}

const DB_NAME = "edutest-exam";
const STORE = "queue";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: "key" }).createIndex("attemptId", "attemptId");
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB ochilmadi"));
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("IndexedDB tranzaksiyasi xato"));
    tx.onabort = () => reject(tx.error ?? new Error("IndexedDB tranzaksiyasi bekor qilindi"));
  });
}

class IdbQueueStore implements QueueStore {
  readonly persistent = true;
  constructor(private readonly db: IDBDatabase) {}

  async put(item: QueueItem) {
    const tx = this.db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(item);
    await done(tx);
  }

  list(attemptId: string): Promise<QueueItem[]> {
    return new Promise((resolve, reject) => {
      const req = this.db
        .transaction(STORE, "readonly")
        .objectStore(STORE)
        .index("attemptId")
        .getAll(IDBKeyRange.only(attemptId));
      req.onsuccess = () => resolve(req.result as QueueItem[]);
      req.onerror = () => reject(req.error ?? new Error("IndexedDB o'qilmadi"));
    });
  }

  async deleteIfUnchanged(key: string, idempotencyKey: string) {
    const tx = this.db.transaction(STORE, "readwrite");
    const store = tx.objectStore(STORE);
    const req = store.get(key);
    req.onsuccess = () => {
      const current = req.result as QueueItem | undefined;
      if (current && current.idempotencyKey === idempotencyKey) store.delete(key);
    };
    await done(tx);
  }
}

export class MemoryQueueStore implements QueueStore {
  readonly persistent = false;
  private readonly items = new Map<string, QueueItem>();

  async put(item: QueueItem) {
    this.items.set(item.key, item);
  }
  async list(attemptId: string) {
    return [...this.items.values()].filter((i) => i.attemptId === attemptId);
  }
  async deleteIfUnchanged(key: string, idempotencyKey: string) {
    if (this.items.get(key)?.idempotencyKey === idempotencyKey) this.items.delete(key);
  }
}

let shared: Promise<QueueStore> | null = null;

export function getQueueStore(): Promise<QueueStore> {
  shared ??= (async () => {
    try {
      if (typeof indexedDB === "undefined") return new MemoryQueueStore();
      return new IdbQueueStore(await openDb());
    } catch {
      return new MemoryQueueStore();
    }
  })();
  return shared;
}
