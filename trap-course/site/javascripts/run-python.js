(function () {
  const PYODIDE_URL = "https://cdn.jsdelivr.net/pyodide/v0.27.2/full/pyodide.js";
  let pyodidePromise = null;

  function appendLine(outputEl, text) {
    outputEl.textContent += text + "\n";
  }

  function loadScriptOnce(src) {
    const existing = document.querySelector(`script[data-pyodide-src=\"${src}\"]`);
    if (existing) {
      if (window.loadPyodide) {
        return Promise.resolve();
      }
      return new Promise((resolve, reject) => {
        existing.addEventListener("load", () => resolve());
        existing.addEventListener("error", reject);
      });
    }

    return new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = src;
      script.async = true;
      script.dataset.pyodideSrc = src;
      script.onload = () => resolve();
      script.onerror = () => reject(new Error("Pyodide script could not be loaded"));
      document.head.appendChild(script);
    });
  }

  async function getPyodide() {
    if (!pyodidePromise) {
      pyodidePromise = (async () => {
        if (!window.loadPyodide) {
          await loadScriptOnce(PYODIDE_URL);
        }
        const py = await window.loadPyodide();
        return py;
      })();
    }
    return pyodidePromise;
  }

  function attachRunnerToBlock(codeEl) {
    const preEl = codeEl.parentElement;
    if (!preEl || preEl.dataset.pyRunnerInit === "1") {
      return;
    }
    preEl.dataset.pyRunnerInit = "1";

    const host = preEl.parentElement && preEl.parentElement.classList.contains("highlight")
      ? preEl.parentElement
      : preEl;

    const controls = document.createElement("div");
    controls.className = "py-runner-controls";

    const runButton = document.createElement("button");
    runButton.type = "button";
    runButton.className = "md-button md-button--primary py-runner-button";
    runButton.textContent = "Run";

    const outputEl = document.createElement("pre");
    outputEl.className = "py-runner-output";
    outputEl.hidden = true;

    controls.appendChild(runButton);
    host.appendChild(controls);
    host.appendChild(outputEl);

    runButton.addEventListener("click", async () => {
      runButton.disabled = true;
      runButton.textContent = "Running...";
      outputEl.hidden = false;
      outputEl.textContent = "";

      try {
        appendLine(outputEl, "Loading Python runtime...");
        const py = await getPyodide();

        outputEl.textContent = "";
        py.setStdout({
          batched: (text) => appendLine(outputEl, text)
        });
        py.setStderr({
          batched: (text) => appendLine(outputEl, text)
        });

        const result = await py.runPythonAsync(codeEl.textContent);
        if (typeof result !== "undefined" && result !== null) {
          appendLine(outputEl, String(result));
        }
      } catch (error) {
        appendLine(outputEl, `Error: ${error}`);
      } finally {
        runButton.disabled = false;
        runButton.textContent = "Run";
      }
    });
  }

  function findNextCodeBlockAfterHeading(headingEl) {
    let node = headingEl.nextElementSibling;
    while (node) {
      if (node.matches && node.matches("h1, h2, h3, h4, h5, h6")) {
        return null;
      }
      if (node.matches && node.matches("div.highlight")) {
        const codeEl = node.querySelector("pre > code");
        if (codeEl) {
          return codeEl;
        }
      }
      node = node.nextElementSibling;
    }
    return null;
  }

  function initPythonRunners() {
    // Fallback for environments that keep language-python classes.
    const directPythonBlocks = document.querySelectorAll("pre > code.language-python");
    directPythonBlocks.forEach((codeEl) => attachRunnerToBlock(codeEl));

    // Material + Pygments output often omits language-* classes.
    // Attach only to explicit sample sections to avoid pseudo syntax blocks.
    const sampleHeadings = document.querySelectorAll("h2, h3");
    sampleHeadings.forEach((headingEl) => {
      const title = (headingEl.textContent || "").trim();
      if (!/(サンプルコード|機械学習向けの例)/.test(title)) {
        return;
      }
      const codeEl = findNextCodeBlockAfterHeading(headingEl);
      if (codeEl) {
        attachRunnerToBlock(codeEl);
      }
    });
  }

  document.addEventListener("DOMContentLoaded", initPythonRunners);

  if (typeof document$ !== "undefined" && document$.subscribe) {
    document$.subscribe(() => {
      initPythonRunners();
    });
  }
})();
