// The label a packaged build shows for itself, in the window footer and in the
// file properties of the exe: the package version, the UTC day of the build
// and the commit it was built from, as SemVer build metadata. Example:
//   0.1.0-preview.7+2026-12-27-3b878d3
// The package version changes only at a release, so it cannot tell two builds
// apart. forge.config.cjs passes this label to the packager as appVersion.
// The packager splits it on "." into at most four parts and reads each as a
// number for the exe, so the day and the commit are joined with "-".
// CommonJS, because forge.config.cjs loads it with require.
const { execFileSync } = require("node:child_process");
const { version } = require("../package.json");

// BUILD_COMMIT is for a build whose checkout is not the commit to name: the
// pull request check builds GitHub's merge commit, which is on no branch, and
// names the head of the pull request. Without it, HEAD of `cwd` is named.
function buildCommit(cwd = process.cwd(), env = process.env) {
  const id =
    env.BUILD_COMMIT ||
    execFileSync("git", ["rev-parse", "HEAD"], { cwd, encoding: "utf8" });
  return id.trim().slice(0, 7);
}

function buildLabel(cwd, env) {
  const day = new Date().toISOString().slice(0, 10);
  return `${version}+${day}-${buildCommit(cwd, env)}`;
}

module.exports = { buildCommit, buildLabel };
if (require.main === module) console.log(buildLabel());
