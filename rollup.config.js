// 职责：Rollup 构建配置
import { readFileSync } from 'node:fs';
import { nodeResolve } from '@rollup/plugin-node-resolve';
import terser from '@rollup/plugin-terser';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
const esmInput = 'src/index.js';
const autoInput = 'src/auto-entry.js';

const nodeResolvePlugin = () => nodeResolve();

/** 以 package.json.version 为单一真相，构建时注入 VERSION 常量，避免版本双份维护漂移。 */
function injectVersion() {
  return {
    name: 'inject-version',
    transform(code, id) {
      if (id.replaceAll('\\', '/').endsWith('/src/lifecycle.js')) {
        return code.replace(
          /export const VERSION = ['"][^'"]*['"];/,
          `export const VERSION = '${pkg.version}';`,
        );
      }
      return null;
    },
  };
}

export default [
  {
    input: esmInput,
    output: {
      file: 'dist/lifecycle-kit.esm.js',
      format: 'es',
    },
    plugins: [injectVersion(), nodeResolvePlugin()],
  },
  {
    input: esmInput,
    output: {
      file: 'dist/lifecycle-kit.cjs',
      format: 'cjs',
      exports: 'named',
    },
    plugins: [injectVersion(), nodeResolvePlugin()],
  },
  {
    input: autoInput,
    output: {
      file: 'dist/lifecycle-kit.iife.js',
      format: 'iife',
      name: 'LifecycleKit',
      exports: 'default',
    },
    plugins: [injectVersion(), nodeResolvePlugin(), terser()],
  },
  {
    input: autoInput,
    output: {
      file: 'auto.js',
      format: 'iife',
      name: 'LifecycleKit',
      exports: 'default',
      banner: '/* lifecycle-kit 自动安装脚本（由 src/ 构建生成，请勿手动编辑） */',
    },
    plugins: [injectVersion(), nodeResolvePlugin()],
  },
];
