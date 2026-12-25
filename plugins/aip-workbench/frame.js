// Installed in srcdoc before the workbench module. Only the embedding tab owns
// the other port. The child never sends a path, an account or a session id.
(() => {
  window.__AIP_DESKTOP__ = true;
  let serial = 0;
  const pending = new Map();
  const ready = new Promise(resolve => {
    function connect(event) {
      if (event.source !== parent || event.data !== 'aip.connect' || !event.ports[0]) return;
      window.removeEventListener('message', connect);
      const port = event.ports[0];
      port.onmessage = ({ data }) => {
        if (data.refresh) window.dispatchEvent(new Event('aip-refresh'));
        else pending.get(data.id)?.(data.result);
      };
      resolve(port);
    }
    window.addEventListener('message', connect);
  });
  window.aipRequest = request => new Promise((resolve, reject) => {
    const id = ++serial;
    const timeout = setTimeout(() => {
      pending.delete(id);
      reject(new Error('工作台连接超时，请重新打开 AIP 标签'));
    }, 18000);
    pending.set(id, result => {
      clearTimeout(timeout);
      pending.delete(id);
      resolve(result);
    });
    ready.then(port => { if (pending.has(id)) port.postMessage({ id, request }); });
  });
})();
