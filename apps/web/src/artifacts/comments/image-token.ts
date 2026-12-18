// A picture in a comment travels as a line of the body: `!img:<artifact id>` (the artifact is owned by the one commented on).
export const IMAGE_TOKEN = "!img:"
export const IMAGE_LINE = /^!img:([0-9a-f-]{36})$/
