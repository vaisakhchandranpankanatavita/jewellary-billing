// Code 128 (set B) barcode drawn as SVG. Works with any USB barcode scanner.
export const PATTERNS = ('212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 '
  + '122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 '
  + '212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 '
  + '113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 '
  + '431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 '
  + '241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 '
  + '131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 2331112').split(' ');
const START_B = 104;
const STOP = 106;

export function encode(textValue) {
  const codes = [...textValue].map((ch) => {
    const code = ch.charCodeAt(0) - 32;
    if (code < 0 || code > 94) throw new RangeError('Barcode supports English letters, digits and symbols only');
    return code;
  });
  const check = codes.reduce((sum, code, i) => sum + code * (i + 1), START_B) % 103;
  return [START_B, ...codes, check, STOP];
}

export function barcodeSvg(textValue) {
  const ns = 'http://www.w3.org/2000/svg';
  const widths = encode(textValue).map((code) => PATTERNS[code]).join('');
  const quiet = 10;
  const total = [...widths].reduce((s, w) => s + Number(w), 0) + quiet * 2;
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', `0 0 ${total} 40`);
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', `Barcode ${textValue}`);
  let x = quiet;
  [...widths].forEach((w, i) => {
    if (i % 2 === 0) {
      const bar = document.createElementNS(ns, 'rect');
      for (const [k, v] of Object.entries({ x, y: 0, width: w, height: 40, fill: '#000' })) bar.setAttribute(k, v);
      svg.append(bar);
    }
    x += Number(w);
  });
  return svg;
}
