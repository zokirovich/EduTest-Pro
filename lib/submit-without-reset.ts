import { startTransition, type FormEvent } from "react";

/**
 * Formani server action'ga yuboradi, lekin React 19 ning avtomatik "form reset"isiz.
 *
 * Muammo: `<form action={formAction}>` da action tugagach React formani reset qiladi. Boshqariladigan
 * (state'dagi) `<select>` shunda ekranda bo'sh ("Sinfni tanlang") bo'lib qoladi, state esa eski
 * qiymatni saqlaydi — keyingi yuborishda brauzer bo'sh qiymatni jo'natadi (sinf tanlanmagan bo'ladi).
 * Yechim: `onSubmit` da FormData'ni o'zimiz yig'amiz va action'ni transition ichida chaqiramiz.
 *
 * Gidratsiyadan oldin bu ishlov beruvchi yo'q — shuning uchun forma `useHydrated` bilan bloklanadi
 * (aks holda brauzer formani GET bilan yuborib, ma'lumotni URL'ga qo'yadi).
 */
export function submitWithoutReset(formAction: (formData: FormData) => void) {
  return (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    startTransition(() => formAction(formData));
  };
}
