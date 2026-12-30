import assert from 'node:assert/strict';

export function rectsOverlap(a, b, gap = 0) {
  return a.left < b.right - gap
    && a.right > b.left + gap
    && a.top < b.bottom - gap
    && a.bottom > b.top + gap;
}

export function assertNoControlOverlap(rects) {
  for (let i = 0; i < rects.length; i += 1) {
    for (let j = i + 1; j < rects.length; j += 1) {
      assert.equal(
        rectsOverlap(rects[i], rects[j]),
        false,
        `Overlap: ${rects[i].id} vs ${rects[j].id}`,
      );
    }
  }
}

export function assertChildrenInsideParent(parent, children) {
  children.forEach((child) => {
    assert.ok(child.left >= parent.left - 1, `${child.id} overflows left`);
    assert.ok(child.right <= parent.right + 1, `${child.id} overflows right of ${parent.id}`);
  });
}

const sample = [
  { id: 'a', left: 0, right: 100, top: 0, bottom: 44 },
  { id: 'b', left: 110, right: 210, top: 0, bottom: 44 },
];
assertNoControlOverlap(sample);
assertChildrenInsideParent({ id: 'p', left: 0, right: 220, top: 0, bottom: 50 }, sample);
assert.throws(() => assertNoControlOverlap([
  { id: 'x', left: 0, right: 120, top: 0, bottom: 40 },
  { id: 'y', left: 100, right: 200, top: 0, bottom: 40 },
]));

console.log('verifyStoreroomControlLayout: ok');
