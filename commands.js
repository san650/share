// Commands describe a single reversible mutation. Each entry has apply/revert
// and a coalesceKey used by history to merge rapid edits to the same field
// into one undo step.

const setField = (state, k, v) => {
  state.doc = { ...state.doc, [k]: v };
};

export const COMMANDS = {
  SET_TITLE: {
    apply:  (s, p) => setField(s, 'title', p.to),
    revert: (s, p) => setField(s, 'title', p.from),
    coalesceKey: () => 'title',
  },
  SET_AUTHOR: {
    apply:  (s, p) => setField(s, 'author', p.to),
    revert: (s, p) => setField(s, 'author', p.from),
    coalesceKey: () => 'author',
  },
  SET_TAGS: {
    apply:  (s, p) => setField(s, 'tags', p.to),
    revert: (s, p) => setField(s, 'tags', p.from),
    coalesceKey: () => 'tags',
  },
  SET_CONTENT: {
    apply:  (s, p) => setField(s, 'content', p.to),
    revert: (s, p) => setField(s, 'content', p.from),
    coalesceKey: () => 'content',
  },
  SET_ENCODING: {
    apply:  (s, p) => setField(s, 'encoding', p.to),
    revert: (s, p) => setField(s, 'encoding', p.from),
    coalesceKey: () => 'encoding',
  },
};

export const makeCommand = (type, payload) => ({ type, payload });

export const coalesceKeyOf = (cmd) =>
  `${cmd.type}:${COMMANDS[cmd.type].coalesceKey(cmd.payload)}`;

export const isNoOp = (cmd) => {
  const { from, to } = cmd.payload;
  if (Array.isArray(from) && Array.isArray(to)) {
    return from.length === to.length && from.every((v, i) => v === to[i]);
  }
  return from === to;
};
