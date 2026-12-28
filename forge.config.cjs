const { buildLabel } = require("./scripts/build-label.cjs");
module.exports = {
  packagerConfig: {
    // The packager writes this to the product version of the exe and to the
    // version of the packaged package.json, which app.getVersion() returns.
    appVersion: buildLabel(),
    icon: "resources/icon.ico",
    asar: true,
    executableName: "FIT Launcher",
    extraResource: ["resources/windows", "resources/examples"],
    ignore: [
      /^\/(?!dist(?:\/|$)|package\.json$|node_modules(?:\/|$)|LICENSE$)/,
    ],
  },
  makers: [{ name: "@electron-forge/maker-zip", platforms: ["win32"] }],
};
