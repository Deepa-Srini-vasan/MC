/**
 * Store features that can be switched off in code.
 *
 * BUILD_A_BOX: "Build your own box" (/boxes, mix-and-match boxes at a box price). Off since 21 Dec 2026 at the
 * client's request: no menu or footer link, the box pages show "not found", and the WhatsApp bot doesn't offer it.
 * Boxes set up in Admin → Bundles are kept; set this to true to bring the feature back.
 */
export const BUILD_A_BOX = false;
