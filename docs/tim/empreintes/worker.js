/* Scientific computation stays off the UI thread; algorithms are the TDM9 Python functions. */
const CDN = "https://cdn.jsdelivr.net/pyodide/v0.27.7/full/";
let runtime;
async function initialize() {
  importScripts(`${CDN}pyodide.js`);
  const py = await loadPyodide({ indexURL: CDN });
  await py.loadPackage([
    "numpy",
    "scipy",
    "scikit-image",
    "opencv-python",
    "pillow",
  ]);
  py.FS.mkdirTree("/fingerprints");
  // Jekyll can omit files whose names start with an underscore.
  py.FS.writeFile("/fingerprints/__init__.py", "");
  for (const name of [
    "detection",
    "orientation",
    "hough",
    "appariement",
    "pipeline",
  ]) {
    const response = await fetch(`../shared/compute/fingerprints/${name}.py`);
    if (!response.ok) throw Error(`Chargement du moteur impossible : ${name}`);
    py.FS.writeFile(`/fingerprints/${name}.py`, await response.text());
  }
  py.runPython(
    "import sys; sys.path.insert(0, '/')\nfrom fingerprints.pipeline import analyze, compare, cache",
  );
  return py;
}
let queue = Promise.resolve();
self.onmessage = ({ data }) => {
  queue = queue.then(async () => {
    try {
      runtime ??= initialize();
      const py = await runtime;
      py.globals.set("request", JSON.stringify(data));
      const result = await py.runPythonAsync(`import json
r = json.loads(request)
if r['action'] == 'analyze':
    result = analyze(r['key'], r['encoded'], r.get('reference', False))
elif r['action'] == 'release':
    cache.pop(r['key'], None)
    result = '{}'
else:
    result = compare(r['suspect'], r['reference'])
result`);
      self.postMessage({ id: data.id, result: JSON.parse(result) });
    } catch (error) {
      self.postMessage({
        id: data.id,
        error: String(error.message || error)
          .split("ValueError: ")
          .pop(),
      });
    }
  });
};
