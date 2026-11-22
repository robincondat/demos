importScripts("../../shared/scripts/scientific-worker.js?v=20261122-v7");
const pyodidePromise = createScientificWorker({
  sharedURL: new URL("../../shared/", self.location.href).href,
  engineURL: new URL("./scientific.py?v=20261122-v7", self.location.href).href,
  modules: ["tds_signals", "tds_fourier", "tds_digitization"],
  moduleVersion: "20261122-v7",
});
