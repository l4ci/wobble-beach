import type { Lang } from '@wobble/shared/languages';

/** One mail's words in one language. The text part reuses the card's lines, so each string is translated once. */
interface PurposeCopy { subject: string; heading: string; lead: string; button: string; ignore: string }
export interface MailCopy {
  tagline: string;
  login: PurposeCopy & { codePrompt: string };
  delete: PurposeCopy & { warning: string };
  /** The code that confirms "sign out other devices" (#2649): no link, so no button. */
  signOut: Omit<PurposeCopy, 'button'> & { codePrompt: string; warning: string };
}

/** Translator context, as the game's i18n context lines: where each string shows and what it must keep. */
export const MAIL_CONTEXT: Readonly<Record<string, string>> = {
  tagline: 'Footer line of every account mail, after "Wobble Beach ·". Same sense as the page title tagline. Keep under 40 characters.',
  'login.subject': 'Subject of the sign-in mail. Starts with "Wobble Beach – ". Keep under 40 characters.',
  'login.heading': 'Big playful heading of the sign-in mail card. Keep under 28 characters.',
  'login.lead': 'Line above the sign-in button; ends with a colon. Also the first line of the plain-text mail, followed by the link.',
  'login.button': 'Sign-in button in the mail. Keep under 18 characters.',
  'login.codePrompt': 'Line above the 6-digit code; ends with a colon. The code only works in the browser that asked for the mail.',
  'login.ignore': 'Small closing line: the reader did not ask for the mail and can ignore it.',
  'delete.subject': 'Subject of the account deletion mail. Starts with "Wobble Beach – ". Keep under 40 characters.',
  'delete.heading': 'Heading of the deletion mail card, a question. Keep under 28 characters.',
  'delete.lead': 'Line above the deletion button: the player asked to delete the account. Also the first line of the plain-text mail.',
  'delete.button': 'Red button that opens the deletion confirmation in the game. It does not delete anything itself. Keep under 22 characters.',
  'delete.warning': 'Must keep all three facts: opening the link deletes nothing; only the explicit confirmation deletes the account and linked cloud saves; local copies stay.',
  'delete.ignore': 'Small closing line: not requested, ignore the mail, the account stays.',
  'signOut.subject': 'Subject of the mail with the code for signing out all other devices. Starts with "Wobble Beach – ". Keep under 40 characters.',
  'signOut.heading': 'Heading of that mail card, a question. Keep under 30 characters.',
  'signOut.lead': 'First line: the player asked to sign all other devices out of the account.',
  'signOut.codePrompt': 'Line above the 6-digit code; ends with a colon. The code only works on the device that asked for it.',
  'signOut.warning': 'Must keep both facts: the code alone signs nothing out; only the confirmation in the game does.',
  'signOut.ignore': 'Small closing line: not requested, ignore the mail, all devices stay signed in.',
};

export const MAIL_COPIES = {
  de: {
    tagline: 'Beach-Volleyball im Browser',
    login: { subject: 'Wobble Beach – Anmeldung', heading: 'Fast am Strand!', lead: 'Bestätige deine Anmeldung bei Wobble Beach:', button: 'Anmelden',
      codePrompt: 'Oder gib diesen Code im Browser ein, in dem du die Anmeldung angefordert hast:', ignore: 'Nicht angefordert? Dann ignoriere diese Mail einfach.' },
    delete: { subject: 'Wobble Beach – Konto löschen', heading: 'Konto löschen?', lead: 'Du hast die Löschung deines Wobble-Beach-Kontos angefordert.', button: 'Löschung prüfen',
      warning: 'Der Link öffnet nur die Bestätigung. Erst die ausdrückliche Bestätigung löscht dein Konto und verknüpfte Cloud-Sicherungen. Lokale Kopien bleiben.', ignore: 'Nicht angefordert? Ignoriere diese Mail, dein Konto bleibt.' },
    signOut: { subject: 'Wobble Beach – Andere Geräte abmelden', heading: 'Andere Geräte abmelden?', lead: 'Du möchtest alle anderen Geräte von deinem Wobble-Beach-Konto abmelden.',
      codePrompt: 'Gib diesen Code auf dem Gerät ein, auf dem du das angefordert hast:', warning: 'Der Code allein meldet nichts ab. Erst deine Bestätigung im Spiel tut das.', ignore: 'Nicht angefordert? Ignoriere diese Mail, alle Geräte bleiben angemeldet.' },
  },
  en: {
    tagline: 'Beach volleyball in your browser',
    login: { subject: 'Wobble Beach – Sign in', heading: 'Almost on the beach!', lead: 'Confirm your sign-in to Wobble Beach:', button: 'Sign in',
      codePrompt: 'Or enter this code in the browser where you requested the sign-in:', ignore: "Didn't ask for this? Just ignore this email." },
    delete: { subject: 'Wobble Beach – Delete account', heading: 'Delete your account?', lead: 'You asked to delete your Wobble Beach account.', button: 'Review deletion',
      warning: 'Opening the link deletes nothing. Only your explicit confirmation deletes your account and linked cloud saves. Local copies remain.', ignore: "Didn't ask for this? Ignore this email; your account stays." },
    signOut: { subject: 'Wobble Beach – Sign out devices', heading: 'Sign out other devices?', lead: 'You asked to sign all other devices out of your Wobble Beach account.',
      codePrompt: 'Enter this code on the device where you asked for it:', warning: 'The code alone signs nothing out. Only your confirmation in the game does.', ignore: "Didn't ask for this? Ignore this email; all devices stay signed in." },
  },
  es: {
    tagline: 'Vóley playa en tu navegador',
    login: { subject: 'Wobble Beach – Iniciar sesión', heading: '¡Ya casi estás en la playa!', lead: 'Confirma tu inicio de sesión en Wobble Beach:', button: 'Iniciar sesión',
      codePrompt: 'O introduce este código en el navegador desde el que has solicitado iniciar sesión:', ignore: '¿No lo has solicitado? Simplemente ignora este correo.' },
    delete: { subject: 'Wobble Beach – Eliminar cuenta', heading: '¿Eliminar tu cuenta?', lead: 'Has solicitado eliminar tu cuenta de Wobble Beach.', button: 'Revisar eliminación',
      warning: 'Abrir el enlace no elimina nada. Solo tu confirmación expresa elimina tu cuenta y las copias en la nube vinculadas. Las copias locales se conservan.', ignore: '¿No lo has solicitado? Ignora este correo; tu cuenta se mantiene.' },
    signOut: { subject: 'Wobble Beach – Cerrar otras sesiones', heading: '¿Cerrar otras sesiones?', lead: 'Has pedido cerrar la sesión de tu cuenta de Wobble Beach en todos los demás dispositivos.',
      codePrompt: 'Introduce este código en el dispositivo desde el que lo has pedido:', warning: 'El código por sí solo no cierra ninguna sesión. Solo lo hace tu confirmación en el juego.', ignore: '¿No lo has pedido? Ignora este correo; todas las sesiones siguen abiertas.' },
  },
  it: {
    tagline: 'Beach volley nel browser',
    login: { subject: 'Wobble Beach – Accedi', heading: 'Quasi in spiaggia!', lead: 'Conferma il tuo accesso a Wobble Beach:', button: 'Accedi',
      codePrompt: 'Oppure inserisci questo codice nel browser da cui hai richiesto l’accesso:', ignore: 'Non l’hai richiesto tu? Ignora pure questa email.' },
    delete: { subject: 'Wobble Beach – Elimina account', heading: 'Eliminare il tuo account?', lead: 'Hai chiesto di eliminare il tuo account Wobble Beach.', button: 'Verifica l’eliminazione',
      warning: 'Aprire il link non elimina nulla. Solo la tua conferma esplicita elimina l’account e i salvataggi cloud collegati. Le copie locali restano.', ignore: 'Non l’hai richiesto tu? Ignora questa email: il tuo account resta.' },
    signOut: { subject: 'Wobble Beach – Disconnetti dispositivi', heading: 'Disconnettere gli altri?', lead: 'Hai chiesto di disconnettere tutti gli altri dispositivi dal tuo account Wobble Beach.',
      codePrompt: 'Inserisci questo codice sul dispositivo da cui l’hai chiesto:', warning: 'Il codice da solo non disconnette nulla. Lo fa soltanto la tua conferma nel gioco.', ignore: 'Non l’hai chiesto tu? Ignora questa email: tutti i dispositivi restano connessi.' },
  },
  fr: {
    tagline: 'Le beach-volley dans ton navigateur',
    login: { subject: 'Wobble Beach – Connexion', heading: 'Presque sur la plage !', lead: 'Confirme ta connexion à Wobble Beach :', button: 'Se connecter',
      codePrompt: 'Ou saisis ce code dans le navigateur où tu as demandé la connexion :', ignore: 'Tu n’as rien demandé ? Ignore simplement cet e-mail.' },
    delete: { subject: 'Wobble Beach – Supprimer le compte', heading: 'Supprimer ton compte ?', lead: 'Tu as demandé la suppression de ton compte Wobble Beach.', button: 'Vérifier la suppression',
      warning: 'Ouvrir le lien ne supprime rien. Seule ta confirmation explicite supprime ton compte et les sauvegardes cloud associées. Les copies locales restent.', ignore: 'Tu n’as rien demandé ? Ignore cet e-mail, ton compte reste.' },
    signOut: { subject: 'Wobble Beach – Déconnecter les appareils', heading: 'Déconnecter les autres ?', lead: 'Tu as demandé à déconnecter tous les autres appareils de ton compte Wobble Beach.',
      codePrompt: 'Saisis ce code sur l’appareil où tu l’as demandé :', warning: 'Le code seul ne déconnecte rien. Seule ta confirmation dans le jeu le fait.', ignore: 'Tu n’as rien demandé ? Ignore cet e-mail, tous les appareils restent connectés.' },
  },
  pl: {
    tagline: 'Siatkówka plażowa w przeglądarce',
    login: { subject: 'Wobble Beach – Logowanie', heading: 'Prawie na plaży!', lead: 'Potwierdź logowanie do Wobble Beach:', button: 'Zaloguj się',
      codePrompt: 'Lub wpisz ten kod w przeglądarce, w której prosisz o zalogowanie:', ignore: 'To nie ty? Po prostu zignoruj tę wiadomość.' },
    delete: { subject: 'Wobble Beach – Usuń konto', heading: 'Usunąć konto?', lead: 'Otrzymaliśmy prośbę o usunięcie twojego konta Wobble Beach.', button: 'Sprawdź usunięcie',
      warning: 'Otwarcie linku niczego nie usuwa. Dopiero twoje wyraźne potwierdzenie usuwa konto i powiązane kopie w chmurze. Lokalne kopie zostają.', ignore: 'To nie ty? Zignoruj tę wiadomość, konto zostaje.' },
    signOut: { subject: 'Wobble Beach – Wyloguj urządzenia', heading: 'Wylogować inne urządzenia?', lead: 'Otrzymaliśmy prośbę o wylogowanie wszystkich innych urządzeń z twojego konta Wobble Beach.',
      codePrompt: 'Wpisz ten kod na urządzeniu, na którym o to prosisz:', warning: 'Sam kod niczego nie wylogowuje. Robi to dopiero twoje potwierdzenie w grze.', ignore: 'To nie ty? Zignoruj tę wiadomość, wszystkie urządzenia pozostaną zalogowane.' },
  },
  tr: {
    tagline: 'Tarayıcıda plaj voleybolu',
    login: { subject: 'Wobble Beach – Giriş', heading: 'Plaja az kaldı!', lead: 'Wobble Beach girişini onayla:', button: 'Giriş yap',
      codePrompt: 'Ya da giriş istediğin tarayıcıya şu kodu gir:', ignore: 'Bunu sen istemediysen bu e-postayı yok say.' },
    delete: { subject: 'Wobble Beach – Hesabı sil', heading: 'Hesabın silinsin mi?', lead: 'Wobble Beach hesabının silinmesini istedin.', button: 'Silmeyi incele',
      warning: 'Bağlantıyı açmak hiçbir şeyi silmez. Hesabını ve bağlı bulut kayıtlarını yalnızca açık onayın siler. Yerel kopyalar kalır.', ignore: 'Bunu sen istemediysen bu e-postayı yok say; hesabın kalır.' },
    signOut: { subject: 'Wobble Beach – Diğer cihazlardan çıkış', heading: 'Diğer cihazlar kapatılsın mı?', lead: 'Wobble Beach hesabından diğer tüm cihazlarda çıkış yapılmasını istedin.',
      codePrompt: 'Bu kodu, isteği yaptığın cihaza gir:', warning: 'Kod tek başına hiçbir cihazdan çıkış yapmaz. Bunu yalnızca oyundaki onayın yapar.', ignore: 'Bunu sen istemediysen bu e-postayı yok say; tüm cihazlarda oturum açık kalır.' },
  },
  da: {
    tagline: 'Beachvolley i din browser',
    login: { subject: 'Wobble Beach – Log ind', heading: 'Næsten på stranden!', lead: 'Bekræft dit login til Wobble Beach:', button: 'Log ind',
      codePrompt: 'Eller skriv denne kode i den browser, hvor du bad om at logge ind:', ignore: 'Har du ikke bedt om det? Så ignorer bare denne e-mail.' },
    delete: { subject: 'Wobble Beach – Slet konto', heading: 'Slet din konto?', lead: 'Du har bedt om at slette din Wobble Beach-konto.', button: 'Gennemse sletning',
      warning: 'Linket sletter ingenting. Kun din udtrykkelige bekræftelse sletter din konto og tilknyttede cloud-gemte spil. Lokale kopier bliver.', ignore: 'Har du ikke bedt om det? Ignorer denne e-mail, din konto bliver.' },
    signOut: { subject: 'Wobble Beach – Log enheder ud', heading: 'Log andre enheder ud?', lead: 'Du har bedt om at logge alle andre enheder ud af din Wobble Beach-konto.',
      codePrompt: 'Skriv denne kode på den enhed, hvor du bad om det:', warning: 'Koden alene logger ingenting ud. Det gør kun din bekræftelse i spillet.', ignore: 'Har du ikke bedt om det? Ignorer denne e-mail, alle enheder forbliver logget ind.' },
  },
} as const satisfies Record<Lang, MailCopy>;
