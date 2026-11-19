import { MAX_AVATAR_BYTES } from "@/lib/limits";

export default {
  title: "Profil",
  intro: "So sehen dich die anderen in PPM: in Aufgaben, Kommentaren und Listen.",
  nameTitle: "Name",
  name: "Dein Name",
  save: "Speichern",
  saved: "Gespeichert.",
  pictureTitle: "Profilbild",
  pictureHint: `PNG, JPEG, WebP oder GIF, höchstens ${MAX_AVATAR_BYTES / 1024 / 1024} MB. Ohne Bild zeigt PPM deine Initialen.`,
  upload: "Bild hochladen",
  replace: "Anderes Bild",
  remove: "Bild entfernen",
  uploading: "Wird hochgeladen …",
  email: (email: string) => `Angemeldet als ${email}. Die Adresse lässt sich nicht ändern.`,
  errors: {
    too_large: `Das Bild ist größer als ${MAX_AVATAR_BYTES / 1024 / 1024} MB.`,
    invalid_image: "Bitte ein Bild im Format PNG, JPEG, WebP oder GIF.",
    disk_full: "Der Speicher auf dem Server ist fast voll. Bitte dem Betreiber Bescheid geben.",
    failed: "Das hat nicht geklappt. Bitte noch einmal versuchen.",
  },
} as const;
