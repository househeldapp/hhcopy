// Standard Expo Babel config. Required by jest-expo's resolveBabelConfig
// for test transforms; a no-op for the Metro/EAS build, which already uses
// babel-preset-expo by default.
module.exports = function (api) {
  api.cache(true);
  return {
    presets: ['babel-preset-expo'],
  };
};
