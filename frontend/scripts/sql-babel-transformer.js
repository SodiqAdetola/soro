// Metro transformer: turns `.sql` files into `export default "<sql>"`; everything else goes to
// Expo's Babel transformer (resolved through the `expo` package, as pnpm does not hoist it).
const expoDir = require('path').dirname(require.resolve('expo/package.json'));
const upstream = require(
  require.resolve('@expo/metro-config/babel-transformer', { paths: [expoDir] }),
);

module.exports.transform = function transform(args) {
  if (args.filename.endsWith('.sql')) {
    return upstream.transform({ ...args, src: `export default ${JSON.stringify(args.src)};` });
  }
  return upstream.transform(args);
};
