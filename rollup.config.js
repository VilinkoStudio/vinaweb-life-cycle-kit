// 职责：Rollup 构建配置
import { nodeResolve } from '@rollup/plugin-node-resolve';
import terser from '@rollup/plugin-terser';

const input = 'src/index.js';

export default [
  {
    input,
    output: {
      file: 'dist/lifecycle-kit.esm.js',
      format: 'es',
    },
    plugins: [nodeResolve()],
  },
  {
    input,
    output: {
      file: 'dist/lifecycle-kit.cjs',
      format: 'cjs',
      exports: 'named',
    },
    plugins: [nodeResolve()],
  },
  {
    input,
    output: {
      file: 'dist/lifecycle-kit.iife.js',
      format: 'iife',
      name: 'LifecycleKit',
      exports: 'named',
      footer:
        "if (typeof window !== 'undefined' && window.LC) { window.LifecycleKit = window.LC; }",
    },
    plugins: [nodeResolve(), terser()],
  },
];
