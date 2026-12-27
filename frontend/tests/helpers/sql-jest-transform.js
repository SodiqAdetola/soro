// Jest transform for `.sql` files: exports the file content as a string (mirrors metro.config.js).
module.exports = {
  process(src) {
    return { code: `module.exports = { __esModule: true, default: ${JSON.stringify(src)} };` };
  },
};
