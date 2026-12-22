/**
 * The Ed25519 public key (SPKI PEM) that every BotDeck update must be signed with. Only its
 * private half, kept off GitHub, can sign a release; see "Releasing" in the README.
 * While this is null, BotDeck never installs an update and points to the Releases page instead.
 */
export const UPDATE_SIGNING_PUBLIC_KEY: string | null = null;
