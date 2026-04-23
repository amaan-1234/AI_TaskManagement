const { NxAppWebpackPlugin } = require('@nx/webpack/app-plugin');
const { join } = require('path');

class PatchExternalsPlugin {
  apply(compiler) {
    const origExternals = compiler.options.externals;
    if (!origExternals) return;

    const patchedExternals = Array.isArray(origExternals)
      ? origExternals.map((ext) => this.wrapExternal(ext))
      : this.wrapExternal(origExternals);

    compiler.options.externals = patchedExternals;
  }

  wrapExternal(originalFn) {
    if (typeof originalFn !== 'function') return originalFn;
    return function (ctx, callback) {
      const request = typeof ctx === 'string' ? ctx : ctx.request;
      if (request && request.startsWith('@org/')) {
        return callback();
      }
      return originalFn(ctx, callback);
    };
  }
}

module.exports = {
  output: {
    path: join(__dirname, 'dist'),
    clean: true,
    ...(process.env.NODE_ENV !== 'production' && {
      devtoolModuleFilenameTemplate: '[absolute-resource-path]',
    }),
  },
  plugins: [
    new NxAppWebpackPlugin({
      target: 'node',
      compiler: 'tsc',
      main: './src/main.ts',
      tsConfig: './tsconfig.app.json',
      assets: ['./src/assets'],
      optimization: false,
      outputHashing: 'none',
      generatePackageJson: false,
      sourceMap: true,
    }),
    new PatchExternalsPlugin(),
  ],
};
