import esbuild from 'esbuild';

const isWatch = process.argv.includes('--watch');
const isTest = process.argv.includes('--test');

if (isTest) {
  await esbuild.build({
    entryPoints: ['src/test/all.test.ts'],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    outfile: 'dist-test/all.test.js',
    sourcemap: true,
    external: ['vscode'],
  });
  console.log('Built dist-test/all.test.js');
} else {
  const ctx = await esbuild.context({
    entryPoints: ['src/extension.ts'],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    outfile: 'dist/extension.js',
    sourcemap: true,
    external: ['vscode'],
    minify: !isWatch,
    logLevel: 'info',
  });

  if (isWatch) {
    await ctx.watch();
    console.log('Watching extension...');
  } else {
    await ctx.rebuild();
    await ctx.dispose();
  }
}
