// Line drawing of a round brilliant cut seen from above, built from its facet geometry.
const NS = 'http://www.w3.org/2000/svg';

export function brilliant() {
  const point = (radius, step) => {
    const angle = (step * Math.PI) / 8;
    return `${(100 + radius * Math.sin(angle)).toFixed(2)},${(100 - radius * Math.cos(angle)).toFixed(2)}`;
  };
  const shapes = [];
  const table = [];
  for (let i = 0; i < 8; i += 1) {
    const at = i * 2;
    table.push(point(48, at));
    // star facet, kite facet and the pair of girdle facets
    shapes.push([point(48, at), point(68, at + 1), point(48, at + 2)]);
    shapes.push([point(48, at), point(68, at - 1), point(96, at), point(68, at + 1)]);
    shapes.push([point(68, at + 1), point(96, at), point(96, at + 1), point(96, at + 2)]);
  }
  shapes.push(table);

  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 200 200');
  svg.setAttribute('class', 'gem');
  svg.setAttribute('aria-hidden', 'true');
  for (const points of shapes) {
    const shape = document.createElementNS(NS, 'polygon');
    shape.setAttribute('points', points.join(' '));
    svg.append(shape);
  }
  return svg;
}
