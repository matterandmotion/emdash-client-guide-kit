/**
 * Plain words for each kind of field the EmDash admin shows. The guide's field tables use them,
 * and the guide's "Field types" article should use the same words.
 */
export const KIND_WORDS = {
  string: 'Short text',
  text: 'Text',
  // EmDash's admin calls a plain multi-line text field ("type": "text") richText: not formatted
  richText: 'Text',
  portableText: 'Rich text',
  number: 'Number',
  integer: 'Whole number',
  url: 'Web address',
  boolean: 'Tick box',
  datetime: 'Date and time',
  select: 'Choice',
  multiSelect: 'Choices',
  image: 'Image',
  file: 'File',
  reference: 'Link to an entry',
  json: 'Data (JSON)',
  slug: 'Slug',
  repeater: 'List of rows',
  blocks: 'Blocks',
};

/** The plain words for a field from src/data/site/model.json. */
export function kindWords(field) {
  if (field.kind === 'number' && field.integer) return KIND_WORDS.integer;
  if (field.kind === 'reference' && field.multiple) return 'Links to entries';
  return KIND_WORDS[field.kind] ?? field.kind;
}
