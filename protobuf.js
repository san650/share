// Minimal protobuf encoder/decoder for the Snippet schema.
//
// Wire format reference (proto3): https://protobuf.dev/programming-guides/encoding/
// - Each field: <tag varint><value>
// - tag = (field_number << 3) | wire_type
// - wire_type 0 = varint, 2 = length-delimited
// - Strings: length-prefixed UTF-8
// - int32: plain varint (negative values use 10 bytes; we only emit non-negative here)
//
// This implementation is generic over the field map in `fields` and supports
// `string`, `int32`, and repeated variants of those — enough for the snippet schema.

import { SNIPPET_FIELDS } from './schema.js';

const WIRE_VARINT = 0;
const WIRE_LEN_DELIM = 2;

const wireTypeFor = (type) => {
  switch (type) {
    case 'int32': return WIRE_VARINT;
    case 'string': return WIRE_LEN_DELIM;
    default: throw new Error(`Unsupported field type: ${type}`);
  }
};

const writeVarint = (out, value) => {
  let v = value >>> 0;
  while (v > 0x7f) {
    out.push((v & 0x7f) | 0x80);
    v >>>= 7;
  }
  out.push(v & 0x7f);
};

const writeTag = (out, fieldNumber, wireType) => {
  writeVarint(out, (fieldNumber << 3) | wireType);
};

const writeString = (out, fieldNumber, str) => {
  const bytes = new TextEncoder().encode(str);
  writeTag(out, fieldNumber, WIRE_LEN_DELIM);
  writeVarint(out, bytes.length);
  for (let i = 0; i < bytes.length; i++) out.push(bytes[i]);
};

const writeInt32 = (out, fieldNumber, value) => {
  writeTag(out, fieldNumber, WIRE_VARINT);
  writeVarint(out, value);
};

export const encodeSnippet = (snippet, fields = SNIPPET_FIELDS) => {
  const out = [];
  for (const f of fields) {
    const v = snippet[f.name];
    if (v == null) continue;
    if (f.repeated) {
      if (!Array.isArray(v)) continue;
      for (const item of v) {
        if (item == null) continue;
        if (f.type === 'string') writeString(out, f.number, String(item));
        else if (f.type === 'int32') writeInt32(out, f.number, item | 0);
      }
    } else {
      if (f.type === 'string') {
        if (v === '') continue; // proto3 skips defaults
        writeString(out, f.number, String(v));
      } else if (f.type === 'int32') {
        if ((v | 0) === 0) continue;
        writeInt32(out, f.number, v | 0);
      }
    }
  }
  return Uint8Array.from(out);
};

const readVarint = (buf, posRef) => {
  let result = 0;
  let shift = 0;
  while (true) {
    if (posRef.pos >= buf.length) throw new Error('varint truncated');
    const b = buf[posRef.pos++];
    result |= (b & 0x7f) << shift;
    if ((b & 0x80) === 0) break;
    shift += 7;
    if (shift > 35) throw new Error('varint too long');
  }
  return result >>> 0;
};

export const decodeSnippet = (bytes, fields = SNIPPET_FIELDS) => {
  const byNumber = new Map(fields.map((f) => [f.number, f]));
  const out = {};
  for (const f of fields) {
    out[f.name] = f.repeated ? [] : (f.type === 'string' ? '' : 0);
  }
  const buf = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const posRef = { pos: 0 };
  const dec = new TextDecoder();
  while (posRef.pos < buf.length) {
    const tag = readVarint(buf, posRef);
    const fieldNumber = tag >>> 3;
    const wireType = tag & 0x7;
    const field = byNumber.get(fieldNumber);
    if (!field) {
      // skip unknown
      if (wireType === WIRE_VARINT) readVarint(buf, posRef);
      else if (wireType === WIRE_LEN_DELIM) {
        const len = readVarint(buf, posRef);
        posRef.pos += len;
      } else {
        throw new Error(`Unknown wire type: ${wireType}`);
      }
      continue;
    }
    if (wireType !== wireTypeFor(field.type)) {
      throw new Error(`Wire type mismatch for field ${field.name}`);
    }
    if (field.type === 'string') {
      const len = readVarint(buf, posRef);
      const str = dec.decode(buf.subarray(posRef.pos, posRef.pos + len));
      posRef.pos += len;
      if (field.repeated) out[field.name].push(str);
      else out[field.name] = str;
    } else if (field.type === 'int32') {
      const v = readVarint(buf, posRef);
      if (field.repeated) out[field.name].push(v);
      else out[field.name] = v;
    }
  }
  return out;
};
