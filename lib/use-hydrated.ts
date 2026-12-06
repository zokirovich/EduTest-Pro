"use client";

import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

/**
 * Serverda va gidratsiyadan oldin `false`, brauzerda React ishga tushgach `true`.
 * Holati faqat React state'da saqlanadigan formalar shu paytgacha bloklanadi:
 * aks holda sekin tarmoqda foydalanuvchi kiritgan qiymat gidratsiyada yo'qoladi.
 */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}
