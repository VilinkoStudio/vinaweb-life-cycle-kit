import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import * as api from '../src/index.js';

const here = dirname(fileURLToPath(import.meta.url));
const dts = readFileSync(join(here, '../types/index.d.ts'), 'utf8');

function declaredMethods(interfaceName) {
  const block = dts.match(
    new RegExp(`export\\s+interface\\s+${interfaceName}\\s*\\{([\\s\\S]*?)\\n\\}`),
  )?.[1];
  assert.ok(block, `未找到 interface ${interfaceName}`);
  const methods = new Set();
  const re = /^\s{2}([A-Za-z_$][\w$]*)\s*(?:<|\()/gm;
  let match;
  while ((match = re.exec(block))) methods.add(match[1]);
  return [...methods].sort();
}

test('公共导出与类型声明一致', () => {
  const runtimeExports = Object.keys(api).sort();
  const declared = new Set();
  const patterns = [
    /export\s+declare\s+(?:const|function)\s+([A-Za-z_$][\w$]*)/g,
    /export\s+const\s+([A-Za-z_$][\w$]*)/g,
  ];
  for (const re of patterns) {
    let match;
    while ((match = re.exec(dts))) declared.add(match[1]);
  }
  assert.ok(/export\s+default\s+singleton/.test(dts));
  assert.deepEqual(runtimeExports, [...declared, 'default'].sort());
});

test('Lifecycle 运行时方法与类型声明一致', () => {
  const lc = api.createLifecycle({ autoBoot: false, ssr: true });
  const runtimeMethods = Object.keys(lc)
    .filter((key) => typeof lc[key] === 'function')
    .sort();
  assert.deepEqual(runtimeMethods, declaredMethods('Lifecycle'));
});

test('Scope 运行时方法与类型声明一致', () => {
  const lc = api.createLifecycle({ autoBoot: false, ssr: true });
  const scope = lc.scope();
  const runtimeMethods = Object.keys(scope)
    .filter((key) => typeof scope[key] === 'function')
    .sort();
  assert.deepEqual(runtimeMethods, declaredMethods('Scope'));
});
