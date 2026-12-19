// 职责：Rollup 构建配置
import { nodeResolve } from '@rollup/plugin-node-resolve';
import terser from '@rollup/plugin-terser';

const esmInput = 'src/index.js';
const autoInput = 'src/auto-entry.js';

const nodeResolvePlugin = () => nodeResolve();

export default [
  {
    input: esmInput,
    output: {
      file: 'dist/lifecycle-kit.esm.js',
      format: 'es',
    },
    plugins: [nodeResolvePlugin()],
  },
  {
    input: esmInput,
    output: {
      file: 'dist/lifecycle-kit.cjs',
      format: 'cjs',
      exports: 'named',
    },
    plugins: [nodeResolvePlugin()],
  },
  {
    input: autoInput,
    output: {
      file: 'dist/lifecycle-kit.iife.js',
      format: 'iife',
      name: 'LifecycleKit',
      exports: 'default',
    },
    plugins: [nodeResolvePlugin(), terser()],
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
    plugins: [nodeResolvePlugin()],
  },
];
