// Shared by the browser asset CLI and the browser-free documentation generator.
const segment = (text) => encodeURIComponent(text).replace(/[!'()*]/g, char => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
export const itemImageFilename = (id) => `${segment(id)}.png`;
// Encode the finished filename too: a literal percent sign is part of the on-disk name.
export const itemImageMarkdownPath = (id) => `../item-images/${segment(itemImageFilename(id))}`;
