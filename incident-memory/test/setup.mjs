// Lets Node run the app source directly: the Forge bundler accepts imports
// without a file extension, Node's ES module loader does not. @forge/* packages
// are replaced by a stub because they need the Forge runtime.
import { registerHooks } from 'node:module';

registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('@forge/')) {
      return { url: new URL('./forge-stub.mjs', import.meta.url).href, shortCircuit: true };
    }
    try {
      return next(specifier, context);
    } catch (err) {
      if (specifier.startsWith('.') && !/\.[cm]?jsx?$/.test(specifier)) {
        for (const suffix of ['.js', '/index.js']) {
          try {
            return next(specifier + suffix, context);
          } catch {
            // try the next suffix
          }
        }
      }
      throw err;
    }
  },
});
