import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const examples = ['react-adapter.js', 'vue-adapter.js', 'svelte-adapter.js'];

for (const file of examples) {
  test(`examples/${file} exposes the lifecycle contract`, () => {
    const source = readFileSync(
      new URL(`../examples/${file}`, import.meta.url),
      'utf8',
    );
    assert.match(source, /export function /);
    assert.match(source, /lc\.mount\(/);
    assert.match(source, /lc\.update\(/);
    assert.match(source, /lc\.unmount\(/);
  });
}
