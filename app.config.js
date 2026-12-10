// Firebase's google-services.json stays out of git: EAS builds get it from the
// GOOGLE_SERVICES_JSON secret file, local builds from the file beside this one.
module.exports = ({ config }) => ({
  ...config,
  android: { ...config.android, googleServicesFile: process.env.GOOGLE_SERVICES_JSON ?? './google-services.json' },
});
