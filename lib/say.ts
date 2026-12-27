/** Picks the English or the Indonesian text. Used by the iOS screens, whose copy sits next to the markup. */
export type Say = (en: string, id: string) => string

export const sayEn: Say = (en) => en
export const sayId: Say = (_en, id) => id
