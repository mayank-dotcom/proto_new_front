const esbuild = require('esbuild');

const isWatch = process.argv.includes('--watch');

const buildOptions = {
    entryPoints: ['./src/extension.js'],
    bundle: true,
    outfile: './dist/extension.js',
    platform: 'node',
    target: 'node18',
    format: 'cjs',
    external: ['vscode', 'tesseract.js', 'playwright'],
    sourcemap: true,
    minify: false,
    logLevel: 'info',
};

if (isWatch) {
    esbuild.context(buildOptions).then(ctx => {
        ctx.watch();
        console.log('[claw] Watching for changes...');
    });
} else {
    esbuild.build(buildOptions).then(() => {
        console.log('[claw] Build complete → dist/extension.js');
    }).catch(() => process.exit(1));
}
