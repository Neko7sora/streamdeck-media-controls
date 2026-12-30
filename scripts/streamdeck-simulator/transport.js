// The local simulator uses an authenticated loopback host. The static build
// replaces this module at bundle time, never based on a connection failure.
export function openPanel() {
  const token = location.hash.slice(1);
  const socket = new WebSocket("ws://" + location.host + "/panel", token || "no-token");
  socket.addEventListener("close", event => {
    if (event.code === 1012 && event.reason === "ui-rebuilt") location.reload();
  });
  return socket;
}

export function loadInspector(frame) {
  frame.src = "/ui/settings.html";
}

export function loadMesh(path) {
  return fetch(path);
}
