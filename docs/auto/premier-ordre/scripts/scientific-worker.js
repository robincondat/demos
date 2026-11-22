importScripts("../../../tds/shared/scripts/scientific-worker.js?v=20261117-settings");
const pyodidePromise = createScientificWorker({
  sharedURL: new URL("../../../tds/shared/", self.location.href).href,
  engineURL: new URL("../../shared/compute/responses.py?v=20261117-settings", self.location.href).href,
  modules: ["tds_signals"],
  packages: ["numpy", "scipy", "matplotlib"],
  pipPackages: ["control==0.10.2"],
});
