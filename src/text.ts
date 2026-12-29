/** Mise en forme de textes, sans affichage. */

/** « 1 fausse note », « 2 fausses notes » : pluriel donné quand il ne suffit pas d'ajouter un s. */
export const plural = (count: number, word: string, words = `${word}s`) => `${count} ${count > 1 ? words : word}`;

export const formatDate = (iso: string) => new Date(iso).toLocaleDateString('fr-FR');

/** Message d'une erreur attrapée, quelle qu'elle soit. */
export const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));
