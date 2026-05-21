// Snippet schema — also used by protobuf.js as the field map.
//
// Wire numbers are stable; do NOT renumber. New fields must use a fresh number.
export const SNIPPET_FIELDS = [
  { name: 'title',     number: 1, type: 'string' },
  { name: 'author',    number: 2, type: 'string' },
  { name: 'tags',      number: 3, type: 'string', repeated: true },
  { name: 'createdAt', number: 4, type: 'string' },
  { name: 'content',   number: 5, type: 'string' },
  { name: 'version',   number: 6, type: 'int32' },
];

export const DUMMY_SNIPPET = {
  title: 'Sample Snippet',
  author: 'Alice',
  tags: ['note', 'demo', 'share'],
  createdAt: '2026-05-21T14:30:00Z',
  content:
    'The quick brown fox jumps over the lazy dog. ' +
    'Pack my box with five dozen liquor jugs. ' +
    'How vexingly quick daft zebras jump.',
  version: 1,
};

export const emptySnippet = () => ({
  title: '',
  author: '',
  tags: [],
  createdAt: new Date().toISOString(),
  content: '',
  version: 1,
});
