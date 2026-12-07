importScripts("../../shared/scripts/scientific-worker.js?v=20261106-tds3");
createScientificWorker({
  sharedURL: new URL("../../shared/", self.location.href).href,
  engineURL: new URL("./scientific.py?v=20261207-layout", self.location.href)
    .href,
  modules: [
    "tds_signals",
    "tds_fourier",
    "tds_convolution",
    "tds_real_filtering",
  ],
  moduleVersion: "20261207-layout",
});
