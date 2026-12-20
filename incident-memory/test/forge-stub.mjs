// Stand-in for the @forge/* packages, which need the Forge runtime to load.
// Unit tests only cover pure functions, so any runtime call is a test error.
const unavailable = () => {
  throw new Error('Forge runtime call in a unit test');
};
const api = { asApp: unavailable, asUser: unavailable };
export default api;
export const route = (strings, ...values) => strings.reduce((out, s, i) => out + s + (i < values.length ? values[i] : ''), '');
export const chat = unavailable;
export const graph = {};
export const kvs = { get: unavailable, set: unavailable, entity: unavailable };
export const Sort = { ASC: 'ASC', DESC: 'DESC' };
export const Queue = class {};
