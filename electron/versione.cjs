/** Vero se `a` e' piu' recente di `b` (numeri x.y.z, con o senza «v»). */
function piuRecente(a, b) {
  const n = (v) => v.replace(/^v/, '').split('.').map(Number), [x, y] = [n(a), n(b)];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}
module.exports = { piuRecente };
